/** Somos Sports staff: OPS_EMAILS, comma-separated. They process imports and back up safety reports. */
import { all } from './db.ts';
import type { SessionUser } from './auth.ts';

const opsEmails = () => (process.env.OPS_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

export function isOps(user: SessionUser | null | undefined) {
	return !!user && opsEmails().includes(user.email.toLowerCase());
}

/** Staff who have an account, to notify in the app. */
export async function opsUserIds() {
	const emails = opsEmails();
	if (!emails.length) return [];
	return (await all<{ id: string }>(`SELECT id FROM users WHERE lower(email) IN (${emails.map(() => '?').join(', ')})`, ...emails)).map((r) => r.id);
}
