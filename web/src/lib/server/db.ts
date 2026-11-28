import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { MIGRATIONS } from './schema.ts';

/**
 * Postgres storage, the system of record for every client (web, iOS,
 * Android) through the REST API in src/routes/api/v1.
 *
 *  - Production: set DATABASE_URL (Railway's Postgres plugin provides it).
 *  - Development and tests: with no DATABASE_URL, an embedded Postgres
 *    (PGlite) runs in-process, stored in data/pglite, or in memory for tests.
 *
 * Queries use `?` placeholders; they are rewritten to $1, $2… here.
 * Migrations run automatically on first use, under an advisory lock so
 * several app instances can start at once.
 */

export type Param = string | number | null;

interface Queryable {
	query(sql: string, params?: Param[]): Promise<{ rows: any[]; affectedRows?: number; rowCount?: number | null }>;
}

interface Driver {
	kind: 'postgres' | 'pglite';
	root: Queryable;
	transaction<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
	listen(channel: string, fn: (payload: string) => void): Promise<void>;
	close(): Promise<void>;
}

// INT8 (COUNT(*), BIGINT identity columns) as plain numbers.
const INT8 = 20;
pg.types.setTypeParser(INT8, (v) => Number(v));

async function postgresDriver(url: string): Promise<Driver> {
	const pool = new pg.Pool({
		connectionString: url,
		max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
		idleTimeoutMillis: 30_000
	});
	pool.on('error', (err) => console.error('[db] idle client error', err));
	let listener: pg.Client | null = null;
	const handlers = new Map<string, Set<(p: string) => void>>();

	async function connectListener() {
		const client = new pg.Client({ connectionString: url });
		client.on('notification', (n) => handlers.get(n.channel)?.forEach((fn) => fn(n.payload ?? '')));
		client.on('error', (err) => {
			console.error('[db] listener error, reconnecting', err.message);
			listener = null;
			setTimeout(() => void connectListener().catch(() => {}), 2000);
		});
		await client.connect();
		for (const ch of handlers.keys()) await client.query(`LISTEN "${ch}"`);
		listener = client;
	}

	return {
		kind: 'postgres',
		root: pool,
		async transaction(fn) {
			const client = await pool.connect();
			try {
				await client.query('BEGIN');
				const out = await fn(client);
				await client.query('COMMIT');
				return out;
			} catch (err) {
				await client.query('ROLLBACK').catch(() => {});
				throw err;
			} finally {
				client.release();
			}
		},
		async listen(channel, fn) {
			const isNew = !handlers.has(channel);
			if (isNew) handlers.set(channel, new Set());
			handlers.get(channel)!.add(fn);
			if (!listener) await connectListener();
			else if (isNew) await listener.query(`LISTEN "${channel}"`);
		},
		async close() {
			await listener?.end().catch(() => {});
			await pool.end();
		}
	};
}

async function pgliteDriver(dataDir: string | null): Promise<Driver> {
	const { PGlite } = await import('@electric-sql/pglite');
	if (dataDir) mkdirSync(dataDir, { recursive: true });
	const db = new PGlite(dataDir ?? undefined, { parsers: { [INT8]: (v: string) => Number(v) } });
	await db.waitReady;
	return {
		kind: 'pglite',
		root: db,
		// PGlite runs one transaction at a time; other queries wait for it.
		transaction: (fn) => db.transaction((tx) => fn(tx)),
		async listen(channel, fn) {
			await db.listen(channel, fn);
		},
		close: () => db.close()
	};
}

let driverPromise: Promise<Driver> | null = null;
const txStore = new AsyncLocalStorage<Queryable>();

function selectDriver(): Promise<Driver> {
	const url = process.env.DATABASE_URL;
	if (url) return postgresDriver(url);
	if (process.env.NODE_ENV === 'production' && !process.env.SOMOSSPORTS_ALLOW_EMBEDDED_DB) {
		throw new Error('DATABASE_URL is not set. Production needs a real Postgres database.');
	}
	const dir = process.env.SOMOSSPORTS_PGLITE ?? resolve('data/pglite');
	return pgliteDriver(dir === ':memory:' ? null : dir);
}

async function driver(): Promise<Driver> {
	if (!driverPromise) {
		driverPromise = (async () => {
			const d = await selectDriver();
			await migrate(d);
			return d;
		})();
		driverPromise.catch(() => (driverPromise = null));
	}
	return driverPromise;
}

/** Which database is in use (for the health check). */
export async function dbKind() {
	return (await driver()).kind;
}

/** For tests and the seed script: start over with a fresh database. */
export async function resetDb(target: ':memory:' | string = ':memory:') {
	await closeDb();
	if (target === ':memory:' && !process.env.DATABASE_URL) process.env.SOMOSSPORTS_PGLITE = ':memory:';
	return driver();
}

export async function closeDb() {
	if (!driverPromise) return;
	const d = await driverPromise.catch(() => null);
	driverPromise = null;
	await d?.close();
}

/** Rewrite `?` placeholders to $1, $2… (ignoring any inside quoted strings). */
export function toPg(sql: string) {
	let out = '';
	let n = 0;
	let quote: string | null = null;
	for (const ch of sql) {
		if (quote) {
			if (ch === quote) quote = null;
			out += ch;
		} else if (ch === "'" || ch === '"') {
			quote = ch;
			out += ch;
		} else if (ch === '?') {
			out += `$${++n}`;
		} else out += ch;
	}
	return out;
}

async function exec(sql: string, params: Param[]) {
	const q = txStore.getStore() ?? (await driver()).root;
	return q.query(toPg(sql), params);
}

export async function all<T>(sql: string, ...params: Param[]): Promise<T[]> {
	return (await exec(sql, params)).rows as T[];
}

export async function get<T>(sql: string, ...params: Param[]): Promise<T | undefined> {
	return (await exec(sql, params)).rows[0] as T | undefined;
}

/** Runs a statement; returns how many rows it changed. */
export async function run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
	const res = await exec(sql, params);
	return { changes: res.affectedRows ?? res.rowCount ?? 0 };
}

/** Runs fn in a transaction. Nested calls join the outer transaction. */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
	if (txStore.getStore()) return fn();
	const d = await driver();
	return d.transaction((q) => txStore.run(q, fn));
}

/** Postgres NOTIFY, delivered to every app instance that listens. */
export async function publish(channel: string, payload: string) {
	await run('SELECT pg_notify(?, ?)', channel, payload);
}

export async function listen(channel: string, fn: (payload: string) => void) {
	await (await driver()).listen(channel, fn);
}

/** Apply any pending migrations on the open database (used after an in-place reset). */
export async function remigrate() {
	await migrate(await driver());
}

async function migrate(d: Driver) {
	await d.transaction(async (q) => {
		// Only one instance migrates at a time; the others wait, then see nothing to do.
		await q.query('SELECT pg_advisory_xact_lock(724001)');
		await q.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
		const done = new Set((await q.query('SELECT version FROM schema_migrations')).rows.map((r) => Number(r.version)));
		for (const m of MIGRATIONS) {
			if (done.has(m.version)) continue;
			for (const stmt of m.sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await q.query(stmt);
			await q.query('INSERT INTO schema_migrations (version, applied_at) VALUES ($1, $2)', [m.version, now()]);
			if (process.env.NODE_ENV !== 'test') console.info(`[db] applied migration ${m.version}: ${m.name}`);
		}
	});
}

export function now() {
	return new Date().toISOString();
}

export function id(prefix: string) {
	return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

/** Short human-friendly code for invites, e.g. "K7Q-4MZ". */
export function inviteCode() {
	const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
	const bytes = crypto.getRandomValues(new Uint8Array(6));
	const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
	return `${chars.slice(0, 3).join('')}-${chars.slice(3).join('')}`;
}

/** Long unguessable token for calendar feeds, sessions and email links. */
export function secretToken(bytes = 24) {
	return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('base64url');
}

/** `IN (?, ?, ?)` placeholders for a list; a list that matches nothing when empty. */
export function inList(values: unknown[]) {
	return values.length ? values.map(() => '?').join(',') : 'NULL';
}
