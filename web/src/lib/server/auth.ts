import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { get, run, now, secretToken } from './db.ts';

export interface SessionUser {
	id: string;
	email: string;
	name: string;
	householdId: string | null;
	playerId: string | null;
}

interface UserRow {
	id: string;
	email: string;
	name: string;
	household_id: string | null;
	player_id: string | null;
	password_hash: string;
}

const SESSION_DAYS = 60;

export function hashPassword(password: string) {
	const salt = randomBytes(16);
	const key = scryptSync(password, salt, 32);
	return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string) {
	const [scheme, saltB64, keyB64] = stored.split('$');
	if (scheme !== 'scrypt') return false;
	const expected = Buffer.from(keyB64, 'base64');
	const actual = scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length);
	return timingSafeEqual(expected, actual);
}

function sha256(value: string) {
	return createHash('sha256').update(value).digest('hex');
}

export function toSessionUser(row: Omit<UserRow, 'password_hash'>): SessionUser {
	return {
		id: row.id,
		email: row.email,
		name: row.name,
		householdId: row.household_id,
		playerId: row.player_id
	};
}

export function findUserByEmail(email: string) {
	return get<UserRow>('SELECT * FROM users WHERE email = ?', email.trim());
}

export function checkCredentials(email: string, password: string): SessionUser | null {
	const row = findUserByEmail(email);
	if (!row || !verifyPassword(password, row.password_hash)) return null;
	return toSessionUser(row);
}

/** Creates a session and returns the raw bearer token (only its hash is stored). */
export function createSession(userId: string, client: 'web' | 'ios' | 'android') {
	const token = secretToken(32);
	const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
	run(
		'INSERT INTO sessions (token_hash, user_id, client, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
		sha256(token),
		userId,
		client,
		now(),
		expires
	);
	return token;
}

export function userForToken(token: string): SessionUser | null {
	const row = get<UserRow & { expires_at: string }>(
		`SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
		sha256(token)
	);
	if (!row) return null;
	if (row.expires_at < now()) {
		destroySession(token);
		return null;
	}
	return toSessionUser(row);
}

export function destroySession(token: string) {
	run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
}

export const SESSION_COOKIE = 'tl_session';
