/**
 * Somos Sports staff (the operators of the app), and what each role can do.
 *
 *  - Roles live in ops_staff and are managed from /ops/staff by an admin.
 *  - OPS_EMAILS (comma-separated) still lets someone in as an admin, so there is always a way in
 *    on a fresh database. Those addresses also get emailed about imports and escalated reports.
 */
import { all } from './db.ts';
import type { SessionUser } from './auth.ts';
import { forbidden, notFound } from './errors.ts';

export type StaffRole = 'support' | 'moderator' | 'finance' | 'admin';
export const STAFF_ROLES: StaffRole[] = ['support', 'moderator', 'finance', 'admin'];

/**
 *  - lookup: search accounts, read their history, payments and messages sent to them; imports; venues;
 *    fix invites and emails; view the app as someone (read-only); resend consent and verification.
 *  - moderate: act on reports (warn, remove content, suspend, ban).
 *  - trust: mark organizations and teams watched, frozen or verified.
 *  - money: refunds and disputes.
 *  - admin: staff, deleting accounts.
 */
export type Capability = 'lookup' | 'moderate' | 'trust' | 'money' | 'admin';
const CAN: Record<Capability, StaffRole[]> = {
	lookup: ['support', 'moderator', 'finance', 'admin'],
	moderate: ['moderator', 'admin'],
	trust: ['moderator', 'finance', 'admin'],
	money: ['finance', 'admin'],
	admin: ['admin']
};

export const opsEmails = () => (process.env.OPS_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

/** Their staff role: from ops_staff, or admin when their email is in OPS_EMAILS. */
export function staffRole(user: SessionUser | null | undefined): StaffRole | null {
	if (!user) return null;
	if (opsEmails().includes(user.email.toLowerCase())) return 'admin';
	return user.staffRole ?? null;
}

export function isOps(user: SessionUser | null | undefined) {
	return !!staffRole(user);
}

export function staffCan(user: SessionUser | null | undefined, cap: Capability) {
	const role = staffRole(user);
	return !!role && CAN[cap].includes(role);
}

/** Staff pages and APIs answer 404 to everyone else, so they can't be found by probing. Staff
 * without the capability are told so (they know the page exists). */
export function requireStaff(user: SessionUser | null | undefined, cap: Capability = 'lookup'): StaffRole {
	const role = staffRole(user);
	if (!role) throw notFound('Not found');
	if (!CAN[cap].includes(role))
		throw forbidden(
			{
				lookup: 'Staff only',
				moderate: 'Only moderators and admins can do that',
				trust: 'Only moderators, finance and admins can do that',
				money: 'Only finance and admins can do that',
				admin: 'Only Somos Sports admins can do that'
			}[cap]
		);
	return role;
}

/** Staff who have an account, to notify in the app. */
export async function opsUserIds() {
	const emails = opsEmails();
	const rows = await all<{ id: string }>(
		`SELECT id FROM users WHERE id IN (SELECT user_id FROM ops_staff)${emails.length ? ` OR lower(email) IN (${emails.map(() => '?').join(', ')})` : ''}`,
		...emails
	);
	return rows.map((r) => r.id);
}

/** Where staff get emailed (imports to process, reports nobody else can review): OPS_EMAILS and every staff account. */
export async function opsEmailAddresses() {
	const rows = await all<{ email: string }>('SELECT u.email FROM ops_staff o JOIN users u ON u.id = o.user_id');
	return [...new Set([...opsEmails(), ...rows.map((r) => r.email.toLowerCase())])];
}
