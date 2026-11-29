/**
 * Sealed signature records. Each one is canonical JSON (keys sorted) of
 * exactly what was signed, plus a SHA-256 hash over the previous record's
 * hash and this JSON, so the records form one chain: changing or removing a
 * record breaks every link after it. Each hash is then timestamped by a
 * public authority (tsa.ts), which proves when it existed without relying on
 * our clock.
 */
import { createHash } from 'node:crypto';
import { all, get, run, tx } from './db.ts';
import { readToken, timestamp } from './tsa.ts';

export const GENESIS = '0'.repeat(64);

export function canonical(v: unknown): string {
	if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
	if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
	return `{${Object.keys(v)
		.filter((k) => (v as Record<string, unknown>)[k] !== undefined)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
		.join(',')}}`;
}

export const sealHash = (prev: string, sealed: string) => createHash('sha256').update(`${prev}\n${sealed}`).digest('hex');

/** The short code printed on a signed copy, for checking it on the verify page. */
export const verifyCode = (hash: string) => hash.slice(0, 16);

/**
 * Add a record to the chain. Runs inside the caller's transaction; the head row is
 * locked so two signatures at once can't both claim the same place.
 */
export async function appendSeal(responseId: string, payload: Record<string, unknown>) {
	return tx(async () => {
		const head = (await get<{ seq: number; hash: string }>("SELECT seq, hash FROM seal_heads WHERE name = 'forms' FOR UPDATE"))!;
		const seq = Number(head.seq) + 1;
		const sealed = canonical({ ...payload, seq, prev: head.hash });
		const hash = sealHash(head.hash, sealed);
		await run('UPDATE form_responses SET seq = ?, sealed = ?, prev_hash = ?, record_hash = ? WHERE id = ?', seq, sealed, head.hash, hash, responseId);
		await run("UPDATE seal_heads SET seq = ?, hash = ? WHERE name = 'forms'", seq, hash);
		return { seq, hash };
	});
}

/** Timestamp one record now (after it's committed). Failures are retried by the sweep. */
export async function timestampRecord(responseId: string) {
	const r = await get<{ record_hash: string | null; tsa_token: string | null }>('SELECT record_hash, tsa_token FROM form_responses WHERE id = ?', responseId);
	if (!r?.record_hash || r.tsa_token) return;
	const ts = await timestamp(r.record_hash);
	if (ts) await run('UPDATE form_responses SET tsa_token = ?, tsa_url = ?, tsa_time = ?, tsa_authority = ? WHERE id = ? AND tsa_token IS NULL', ts.token, ts.url, ts.time, ts.authority, responseId);
	else await run('UPDATE form_responses SET tsa_tries = tsa_tries + 1 WHERE id = ?', responseId);
}

/** Hourly: timestamp anything the authorities were down for. Gives up after a day of tries. */
export async function sweepTimestamps() {
	for (const r of await all<{ id: string }>('SELECT id FROM form_responses WHERE record_hash IS NOT NULL AND tsa_token IS NULL AND tsa_tries < 24 ORDER BY seq LIMIT 50')) await timestampRecord(r.id);
}

export interface SealCheck {
	/** The record's JSON still hashes to its stored hash. */
	intact: boolean;
	/** The next record (if any) still points at this one. */
	linked: boolean;
	/** The timestamp token is valid for this hash. */
	timestamp: { time: string; authority: string } | null;
	timestampError?: string;
}

type SealRow = { seq: number | null; sealed: string | null; prev_hash: string | null; record_hash: string | null; tsa_token: string | null };

export async function checkSeal(r: SealRow): Promise<SealCheck | null> {
	if (!r.sealed || !r.record_hash || !r.prev_hash) return null;
	let inner: { seq?: number; prev?: string } = {};
	try {
		inner = JSON.parse(r.sealed);
	} catch {
		/* a broken record fails below */
	}
	const intact = inner.prev === r.prev_hash && Number(inner.seq) === Number(r.seq) && sealHash(r.prev_hash, r.sealed) === r.record_hash;
	const next = await get<{ prev_hash: string }>('SELECT prev_hash FROM form_responses WHERE seq = ?', Number(r.seq) + 1);
	const head = await get<{ seq: number; hash: string }>("SELECT seq, hash FROM seal_heads WHERE name = 'forms'");
	const linked = next ? next.prev_hash === r.record_hash : Number(head?.seq) === Number(r.seq) && head?.hash === r.record_hash;
	let ts: SealCheck['timestamp'] = null;
	let timestampError: string | undefined;
	if (r.tsa_token) {
		try {
			const t = readToken(Buffer.from(r.tsa_token, 'base64'), r.record_hash);
			ts = { time: t.time, authority: t.authority };
		} catch (err) {
			timestampError = (err as Error).message;
		}
	}
	return { intact: intact && !timestampError, linked, timestamp: ts, timestampError };
}

/** Walk the whole chain. For the ops integrity check and tests. */
export async function verifyChain() {
	const rows = await all<SealRow & { id: string }>('SELECT id, seq, sealed, prev_hash, record_hash, tsa_token FROM form_responses WHERE seq IS NOT NULL ORDER BY seq');
	let prev = GENESIS;
	const problems: string[] = [];
	let expect = 1;
	for (const r of rows) {
		if (Number(r.seq) !== expect) problems.push(`record ${expect} is missing`);
		expect = Number(r.seq) + 1;
		if (r.prev_hash !== prev) problems.push(`record ${r.seq} doesn’t follow the one before it`);
		if (sealHash(r.prev_hash ?? '', r.sealed ?? '') !== r.record_hash) problems.push(`record ${r.seq} was changed`);
		prev = r.record_hash ?? '';
	}
	const head = await get<{ seq: number; hash: string }>("SELECT seq, hash FROM seal_heads WHERE name = 'forms'");
	if (head && (Number(head.seq) !== expect - 1 || head.hash !== prev)) problems.push('the newest records are missing');
	return { records: rows.length, ok: problems.length === 0, problems };
}
