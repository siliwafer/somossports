/**
 * Fixed-window rate limits, stored in Postgres so they hold across every
 * app instance. Used on sign-in, sign-up, password reset and other
 * endpoints that send email or could be brute-forced.
 */
import { get } from './db.ts';
import { tooManyRequests } from './errors.ts';

export interface Limit {
	/** Max requests per window. */
	max: number;
	/** Window length in seconds. */
	window: number;
}

export const LIMITS = {
	loginPerIp: { max: 50, window: 15 * 60 },
	loginPerEmail: { max: 8, window: 15 * 60 },
	signupPerIp: { max: 10, window: 60 * 60 },
	emailPerAddress: { max: 4, window: 60 * 60 }, // verification / reset / consent emails
	emailPerIp: { max: 15, window: 60 * 60 },
	messagesPerUser: { max: 60, window: 60 },
	writesPerUser: { max: 300, window: 60 },
	feedPerToken: { max: 120, window: 60 * 60 },
	invitePerIp: { max: 30, window: 15 * 60 },
	ticketOrdersPerIp: { max: 30, window: 15 * 60 }
} satisfies Record<string, Limit>;

/** Counts one hit; throws 429 when the key is over its limit. */
export async function limit(key: string, l: Limit) {
	if (process.env.SOMOSSPORTS_DISABLE_RATE_LIMITS === '1') return;
	const nowMs = Date.now();
	const windowStart = Math.floor(nowMs / (l.window * 1000)) * l.window * 1000;
	const row = await get<{ count: number }>(
		`INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
		 ON CONFLICT (key) DO UPDATE SET
		   count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
		   window_start = excluded.window_start
		 RETURNING count`,
		key,
		windowStart
	);
	if (row && row.count > l.max) {
		throw tooManyRequests(Math.ceil((windowStart + l.window * 1000 - nowMs) / 1000));
	}
}

/** Forget a key, e.g. after a successful sign-in. */
export async function clearLimit(key: string) {
	await get('DELETE FROM rate_limits WHERE key = ?', key);
}
