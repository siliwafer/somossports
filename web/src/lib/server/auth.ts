import { scrypt as scryptCb, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { get, run, now, secretToken } from './db.ts';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export interface SessionUser {
	id: string;
	email: string;
	name: string;
	householdId: string | null;
	playerId: string | null;
	/** The player's birthdate when this is a player login (drives the age tier). */
	birthdate: string | null;
	emailVerified: boolean;
	/** Chosen language (en, es, zh), or null to follow the device. */
	locale?: string | null;
	deviceLocale?: string | null;
	/** Somos Sports staff role (ops_staff), if any. OPS_EMAILS also counts: see staff.ts. */
	staffRole?: 'support' | 'moderator' | 'finance' | 'admin' | null;
	/** Suspended until then: no chat and no joining teams (paying what's owed still works). */
	suspendedUntil?: string | null;
}

export interface UserRow {
	id: string;
	email: string;
	name: string;
	household_id: string | null;
	player_id: string | null;
	password_hash: string;
	email_verified_at: string | null;
	birthdate: string | null;
	staff_role?: string | null;
	suspended_until?: string | null;
	banned_at?: string | null;
}

/** Users joined with their player's birthdate: everything a SessionUser needs. */
export const USER_SELECT = `SELECT u.*, p.birthdate, (SELECT o.role FROM ops_staff o WHERE o.user_id = u.id) staff_role FROM users u LEFT JOIN players p ON p.id = u.player_id`;

const SESSION_DAYS = 60;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

export function normalizeEmail(email: string) {
	return email.trim().toLowerCase();
}

export function validEmail(email: unknown): email is string {
	return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function passwordProblem(password: unknown): string | null {
	if (typeof password !== 'string' || password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters`;
	if (password.length > PASSWORD_MAX) return 'Password is too long';
	return null;
}

export async function hashPassword(password: string) {
	const salt = randomBytes(16);
	const key = await scrypt(password, salt, 32);
	return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string) {
	const [scheme, saltB64, keyB64] = stored.split('$');
	if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false;
	const expected = Buffer.from(keyB64, 'base64');
	const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length);
	return timingSafeEqual(expected, actual);
}

// Compared against when the email doesn't exist, so a login takes the same time either way.
let dummyHash: Promise<string> | null = null;
const DUMMY_HASH = () => (dummyHash ??= hashPassword(secretToken(16)));

export function sha256(value: string) {
	return createHash('sha256').update(value).digest('hex');
}

export function toSessionUser(row: Omit<UserRow, 'password_hash'>): SessionUser {
	return {
		id: row.id,
		email: row.email,
		name: row.name,
		householdId: row.household_id,
		playerId: row.player_id,
		birthdate: row.birthdate ?? null,
		emailVerified: !!row.email_verified_at,
		locale: (row as { locale?: string | null }).locale ?? null,
		deviceLocale: (row as { device_locale?: string | null }).device_locale ?? null,
		staffRole: (row.staff_role as SessionUser['staffRole']) ?? null,
		suspendedUntil: row.suspended_until && row.suspended_until > new Date().toISOString() ? row.suspended_until : null
	};
}

export function findUserByEmail(email: string) {
	return get<UserRow>(`${USER_SELECT} WHERE lower(u.email) = ?`, normalizeEmail(email));
}

export async function loadUser(userId: string) {
	const row = await get<UserRow>(`${USER_SELECT} WHERE u.id = ?`, userId);
	return row ? toSessionUser(row) : null;
}

export async function checkCredentials(email: string, password: string): Promise<SessionUser | null> {
	const row = await findUserByEmail(email);
	const ok = await verifyPassword(password, row?.password_hash ?? (await DUMMY_HASH()));
	// A banned account can't sign back in (it reads as a wrong password: nothing to probe).
	return row && ok && !row.banned_at ? toSessionUser(row) : null;
}

/** Creates a session and returns the raw bearer token (only its hash is stored). */
export async function createSession(userId: string, client: 'web' | 'ios' | 'android') {
	const token = secretToken(32);
	const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
	await run(
		'INSERT INTO sessions (token_hash, user_id, client, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
		sha256(token),
		userId,
		client,
		now(),
		expires
	);
	return token;
}

export async function userForToken(token: string): Promise<SessionUser | null> {
	const row = await get<UserRow & { expires_at: string }>(
		`SELECT u.*, p.birthdate, s.expires_at, (SELECT o.role FROM ops_staff o WHERE o.user_id = u.id) staff_role FROM sessions s JOIN users u ON u.id = s.user_id
		 LEFT JOIN players p ON p.id = u.player_id WHERE s.token_hash = ?`,
		sha256(token)
	);
	if (!row || row.banned_at) return null;
	if (row.expires_at < now()) {
		await destroySession(token);
		return null;
	}
	return toSessionUser(row);
}

export async function destroySession(token: string) {
	await run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
}

/** Sign out everywhere, e.g. after a password reset. Optionally keep one session. */
export async function destroyAllSessions(userId: string, keepToken?: string) {
	if (keepToken) await run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', userId, sha256(keepToken));
	else await run('DELETE FROM sessions WHERE user_id = ?', userId);
}

export const SESSION_COOKIE = 'tl_session';

// ---------- One-time email links ----------

export type TokenKind = 'verify_email' | 'reset_password' | 'consent' | 'consent_revoke';

const TOKEN_TTL_HOURS: Record<TokenKind, number> = {
	verify_email: 72,
	reset_password: 1,
	consent: 7 * 24,
	consent_revoke: 365 * 24
};

export async function issueToken(userId: string, kind: TokenKind, data: unknown = null) {
	const token = secretToken(32);
	const expires = new Date(Date.now() + TOKEN_TTL_HOURS[kind] * 3600_000).toISOString();
	await run(
		'INSERT INTO auth_tokens (token_hash, user_id, kind, data, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
		sha256(token),
		userId,
		kind,
		data === null ? null : JSON.stringify(data),
		expires,
		now()
	);
	return token;
}

export interface TokenRecord<T> {
	userId: string;
	data: T;
	tokenHash: string;
}

/** Looks up an unused, unexpired token without consuming it. */
export async function peekToken<T = null>(token: string, kind: TokenKind): Promise<TokenRecord<T> | null> {
	if (!token || token.length > 100) return null;
	const row = await get<{ token_hash: string; user_id: string; data: string | null; expires_at: string; used_at: string | null }>(
		'SELECT * FROM auth_tokens WHERE token_hash = ? AND kind = ?',
		sha256(token),
		kind
	);
	if (!row || row.used_at || row.expires_at < now()) return null;
	return { userId: row.user_id, data: (row.data ? JSON.parse(row.data) : null) as T, tokenHash: row.token_hash };
}

/** Marks a token used. Returns false if someone else used it first. */
export async function consumeToken(tokenHash: string) {
	const res = await run('UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL', now(), tokenHash);
	return res.changes === 1;
}

export async function revokeTokens(userId: string, kind: TokenKind) {
	await run('UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL', now(), userId, kind);
}

/** Housekeeping: drop expired sessions, tokens and rate-limit windows. */
export async function purgeExpired() {
	const ts = now();
	await run('DELETE FROM sessions WHERE expires_at < ?', ts);
	await run('DELETE FROM auth_tokens WHERE expires_at < ?', ts);
	await run('DELETE FROM rate_limits WHERE window_start < ?', Date.now() - 86400_000);
}
