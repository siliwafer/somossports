/**
 * The Somos Sports staff console (/ops): finding an account and everything about it, fixing
 * invites and emails, refunds, viewing the app as someone, data requests, and platform health.
 * Moderation lives in moderation.ts, disputes in disputes.ts, staff roles in staff.ts.
 *
 * Every action here is written to the audit log with the affected person as its subject.
 */
import type { Cookies } from '@sveltejs/kit';
import { all, get, run, now, id, tx } from './db.ts';
import { destroyAllSessions, loadUser, normalizeEmail, validEmail, issueToken, type SessionUser } from './auth.ts';
import { badRequest, notFound } from './errors.ts';
import { requireStaff, staffRole, STAFF_ROLES, opsEmails, type StaffRole } from './staff.ts';
import { readAudit, staffAudit } from './audit.ts';
import { refundLineNow } from './payments.ts';
import { refundOrderNow } from './tickets.ts';
import { exportData, removeAccount, requestPasswordReset, sendVerification } from './accounts.ts';
import { staffResendLink } from './links.ts';
import { sendEmail, consentRequest } from './email.ts';
import { localeOf, withLocale } from './locale.ts';
import { aiSpend } from './importai.ts';

export const VIEW_AS_COOKIE = 'tl_viewas';

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** An account by id, or by email (what staff usually have). */
async function accountId(idOrEmail: unknown, email?: unknown) {
	if (typeof email === 'string' && email.trim()) {
		const u = await get<{ id: string }>('SELECT id FROM users WHERE lower(email) = ?', normalizeEmail(email));
		if (!u) throw badRequest(`No account uses ${email.trim()}`);
		return u.id;
	}
	return str(idOrEmail);
}

// ---------- Search ----------

export interface SearchHit {
	kind: 'user' | 'player' | 'team' | 'club' | 'org' | 'order' | 'payment' | 'dispute';
	id: string;
	title: string;
	sub: string;
	/** Where it opens in the console. */
	href: string;
}

export async function search(user: SessionUser, q: unknown): Promise<SearchHit[]> {
	requireStaff(user);
	const text = str(q, 120);
	if (text.length < 2) return [];
	const like = `%${text.toLowerCase().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
	const digits = text.replace(/\D/g, '');
	const hits: SearchHit[] = [];
	const users = await all<{ id: string; name: string; email: string; phone: string | null; banned_at: string | null; suspended_until: string | null }>(
		`SELECT id, name, email, phone, banned_at, suspended_until FROM users
		 WHERE id = ? OR lower(email) LIKE ? OR lower(name) LIKE ? ${digits.length >= 6 ? "OR regexp_replace(COALESCE(phone, ''), '\\D', '', 'g') LIKE ?" : ''}
		 ORDER BY name LIMIT 25`,
		text, like, like, ...(digits.length >= 6 ? [`%${digits}%`] : [])
	);
	for (const u of users)
		hits.push({ kind: 'user', id: u.id, title: u.name, sub: [u.email, u.phone, u.banned_at ? 'banned' : u.suspended_until && u.suspended_until > now() ? 'suspended' : ''].filter(Boolean).join(' · '), href: `/ops/accounts/${u.id}` });
	const players = await all<{ id: string; name: string; household_id: string; guardian: string | null; guardian_name: string | null }>(
		`SELECT p.id, p.first_name || ' ' || p.last_name name, p.household_id,
		   (SELECT u.id FROM users u WHERE u.household_id = p.household_id AND u.player_id IS NULL ORDER BY u.created_at LIMIT 1) guardian,
		   (SELECT u.name FROM users u WHERE u.household_id = p.household_id AND u.player_id IS NULL ORDER BY u.created_at LIMIT 1) guardian_name
		 FROM players p WHERE p.id = ? OR lower(p.first_name || ' ' || p.last_name) LIKE ? ORDER BY p.first_name LIMIT 15`,
		text, like
	);
	for (const p of players)
		hits.push({ kind: 'player', id: p.id, title: p.name, sub: p.guardian_name ? `Player · family of ${p.guardian_name}` : 'Player · no guardian account', href: p.guardian ? `/ops/accounts/${p.guardian}` : `/ops/accounts?household=${p.household_id}` });
	for (const t of await all<{ id: string; name: string; season: string; trust: string }>('SELECT id, name, season, trust FROM teams WHERE id = ? OR lower(name) LIKE ? ORDER BY name LIMIT 10', text, like))
		hits.push({ kind: 'team', id: t.id, title: t.name, sub: `Team · ${t.season}${t.trust !== 'normal' ? ` · ${t.trust}` : ''}`, href: `/ops/orgs/team/${t.id}` });
	for (const o of await all<{ id: string; name: string; city: string | null; trust: string }>('SELECT id, name, city, trust FROM organizations WHERE id = ? OR lower(name) LIKE ? ORDER BY name LIMIT 10', text, like))
		hits.push({ kind: 'org', id: o.id, title: o.name, sub: `Organization${o.city ? ` · ${o.city}` : ''}${o.trust !== 'normal' ? ` · ${o.trust}` : ''}`, href: `/ops/orgs/org/${o.id}` });
	for (const c of await all<{ id: string; name: string; owner: string | null }>("SELECT c.id, c.name, (SELECT user_id FROM club_roles r WHERE r.club_id = c.id AND r.role = 'owner' LIMIT 1) owner FROM clubs c WHERE c.id = ? OR lower(c.name) LIKE ? ORDER BY c.name LIMIT 10", text, like))
		hits.push({ kind: 'club', id: c.id, title: c.name, sub: 'Club', href: c.owner ? `/ops/accounts/${c.owner}` : '/ops' });
	// Orders and payments by id, Stripe checkout or charge id, or buyer email.
	for (const o of await all<{ id: string; buyer_name: string; buyer_email: string; buyer_user_id: string | null; title: string; status: string }>(
		`SELECT o.id, o.buyer_name, o.buyer_email, o.buyer_user_id, e.title, o.status FROM ticket_orders o JOIN ticket_events e ON e.id = o.ticket_event_id
		 WHERE o.id = ? OR o.checkout_id = ? OR (length(?) > 5 AND lower(o.buyer_email) = ?) ORDER BY o.created_at DESC LIMIT 10`,
		text, text, text, text.toLowerCase()
	))
		hits.push({ kind: 'order', id: o.id, title: `Tickets: ${o.title}`, sub: `${o.buyer_name} · ${o.buyer_email} · ${o.status}`, href: o.buyer_user_id ? `/ops/accounts/${o.buyer_user_id}` : `/ops/accounts?order=${o.id}` });
	for (const p of await all<{ id: string; title: string; paid_by: string | null; household_id: string | null; status: string }>(
		`SELECT p.id, c.title, p.paid_by, p.household_id, p.status FROM payments p JOIN charges c ON c.id = p.charge_id
		 WHERE p.id = ? OR p.checkout_id = ? OR p.id IN (SELECT source_id FROM payout_transfers WHERE source_kind = 'payment' AND stripe_charge_id = ?) LIMIT 10`,
		text, text, text
	)) {
		const guardian = p.paid_by ?? (p.household_id ? (await get<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL ORDER BY created_at LIMIT 1', p.household_id))?.id : null);
		hits.push({ kind: 'payment', id: p.id, title: `Payment: ${p.title}`, sub: p.status, href: guardian ? `/ops/accounts/${guardian}` : '/ops' });
	}
	for (const d of await all<{ id: string; amount_cents: number; status: string }>('SELECT id, amount_cents, status FROM disputes WHERE id = ? OR stripe_charge_id = ?', text, text))
		hits.push({ kind: 'dispute', id: d.id, title: `Dispute ${d.id}`, sub: `$${(Number(d.amount_cents) / 100).toFixed(2)} · ${d.status}`, href: '/ops/disputes' });
	return hits;
}

// ---------- One account ----------

async function requireUserRow(userId: string) {
	const u = await get<Record<string, any>>(
		`SELECT u.*, (SELECT role FROM ops_staff o WHERE o.user_id = u.id) staff_role, p.birthdate FROM users u LEFT JOIN players p ON p.id = u.player_id WHERE u.id = ?`,
		userId
	);
	if (!u) throw notFound('Account not found');
	return u;
}

export async function accountDetail(user: SessionUser, userId: string) {
	requireStaff(user);
	const u = await requireUserRow(userId);
	const hid: string | null = u.household_id;
	const household = hid
		? {
				id: hid,
				name: (await get<{ name: string }>('SELECT name FROM households WHERE id = ?', hid))?.name ?? '',
				guardians: await all<{ id: string; name: string; email: string }>('SELECT id, name, email FROM users WHERE household_id = ? AND player_id IS NULL ORDER BY created_at', hid),
				players: await Promise.all(
					(await all<{ id: string; first_name: string; last_name: string; birthdate: string; consent_verified: number; login: string | null }>(
						'SELECT p.id, p.first_name, p.last_name, p.birthdate, p.consent_verified, (SELECT u.id FROM users u WHERE u.player_id = p.id) login FROM players p WHERE p.household_id = ? ORDER BY p.birthdate',
						hid
					)).map(async (p) => ({
						id: p.id,
						name: `${p.first_name} ${p.last_name}`,
						birthdate: p.birthdate,
						consentVerified: !!p.consent_verified,
						loginUserId: p.login,
						teams: await all<{ id: string; name: string; season: string; jersey: string | null }>(
							'SELECT t.id, t.name, t.season, r.jersey FROM roster r JOIN teams t ON t.id = r.team_id WHERE r.player_id = ? ORDER BY t.name',
							p.id
						)
					}))
				)
			}
		: null;
	const roles = {
		teams: await all<{ id: string; name: string; season: string; role: string }>('SELECT t.id, t.name, t.season, s.role FROM team_staff s JOIN teams t ON t.id = s.team_id WHERE s.user_id = ? ORDER BY t.name', userId),
		clubs: await all<{ id: string; name: string; role: string }>('SELECT c.id, c.name, r.role FROM club_roles r JOIN clubs c ON c.id = r.club_id WHERE r.user_id = ? ORDER BY c.name', userId),
		orgs: await all<{ id: string; name: string; role: string; trust: string }>('SELECT o.id, o.name, r.role, o.trust FROM org_roles r JOIN organizations o ON o.id = r.org_id WHERE r.user_id = ? ORDER BY o.name', userId)
	};
	const payments = hid
		? (await all<Record<string, any>>(
				`SELECT p.id, c.title, c.kind, p.amount_cents, p.charged_cents, p.status, p.method, p.paid_at, p.checkout_id, p.created_at, pl.first_name player,
				   COALESCE(t.name, o.name) payee, pt.stripe_charge_id, pt.status payout_status
				 FROM payments p JOIN charges c ON c.id = p.charge_id LEFT JOIN players pl ON pl.id = p.player_id
				 LEFT JOIN teams t ON t.id = c.team_id LEFT JOIN organizations o ON o.id = c.org_id
				 LEFT JOIN payout_transfers pt ON pt.source_kind = 'payment' AND pt.source_id = p.id
				 WHERE p.household_id = ? OR p.paid_by = ? ORDER BY p.created_at DESC LIMIT 200`,
				hid, userId
			)).map((p) => ({
				id: p.id, title: p.title, kind: p.kind, player: p.player, payee: p.payee, amountCents: Number(p.amount_cents), chargedCents: p.charged_cents === null ? null : Number(p.charged_cents),
				status: p.status, method: p.method, paidAt: p.paid_at, checkoutId: p.checkout_id, stripeChargeId: p.stripe_charge_id, payoutStatus: p.payout_status, createdAt: p.created_at
			}))
		: [];
	const orders = (await all<Record<string, any>>(
		`SELECT o.id, e.title, e.starts_at, o.status, o.charged_cents, o.method, o.checkout_id, o.buyer_email, o.paid_at, o.created_at,
		   (SELECT COUNT(*) FROM ticket_items i WHERE i.order_id = o.id) tickets
		 FROM ticket_orders o JOIN ticket_events e ON e.id = o.ticket_event_id
		 WHERE o.buyer_user_id = ? OR lower(o.buyer_email) = ? ORDER BY o.created_at DESC LIMIT 100`,
		userId, String(u.email).toLowerCase()
	)).map((o) => ({ id: o.id, title: o.title, startsAt: o.starts_at, status: o.status, chargedCents: Number(o.charged_cents), method: o.method, checkoutId: o.checkout_id, buyerEmail: o.buyer_email, paidAt: o.paid_at, tickets: Number(o.tickets), createdAt: o.created_at }));
	const sessions = await all<{ client: string; created_at: string; expires_at: string }>('SELECT client, created_at, expires_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC', userId);
	const devices = await all<{ platform: string; updated_at: string }>('SELECT platform, updated_at FROM devices WHERE user_id = ? ORDER BY updated_at DESC', userId);
	const reportsAgainst = await all<Record<string, any>>(
		`SELECT id, 'report' source, category, reason, status, created_at FROM reports WHERE subject_id = ?
		 UNION ALL SELECT r.id, 'message' source, r.category, r.reason, r.status, r.created_at FROM message_reports r JOIN messages m ON m.id = r.message_id WHERE m.sender_id = ?
		 ORDER BY created_at DESC LIMIT 50`,
		userId, userId
	);
	const reportsFiled = await all<Record<string, any>>(
		`SELECT id, 'report' source, target_label label, category, status, created_at FROM reports WHERE reporter_id = ?
		 UNION ALL SELECT id, 'message' source, 'a message' label, category, status, created_at FROM message_reports WHERE reporter_id = ?
		 ORDER BY created_at DESC LIMIT 50`,
		userId, userId
	);
	const familyLinks = await all<Record<string, any>>(
		`SELECT f.id, f.team_id, t.name team, f.guardian_name, f.guardian_email, f.status, f.players, f.sent_at, f.linked_user_id, f.linked_at
		 FROM family_links f JOIN teams t ON t.id = f.team_id WHERE lower(f.guardian_email) = ? OR f.linked_user_id = ? OR (?::text IS NOT NULL AND f.household_id = ?) ORDER BY f.updated_at DESC LIMIT 50`,
		String(u.email).toLowerCase(), userId, hid, hid
	);
	const role = staffRole(user);
	return {
		id: u.id,
		name: u.name,
		email: u.email,
		emailVerified: !!u.email_verified_at,
		phone: u.phone,
		createdAt: u.created_at,
		playerId: u.player_id,
		birthdate: u.birthdate,
		staffRole: opsEmails().includes(String(u.email).toLowerCase()) ? 'admin' : u.staff_role,
		suspendedUntil: u.suspended_until && u.suspended_until > now() ? u.suspended_until : null,
		suspendedReason: u.suspended_reason,
		bannedAt: u.banned_at,
		bannedReason: u.banned_reason,
		household,
		roles,
		payments,
		orders,
		sessions,
		devices,
		reportsAgainst,
		reportsFiled,
		familyLinks: familyLinks.map((f) => ({ id: f.id, teamId: f.team_id, team: f.team, guardianName: f.guardian_name, guardianEmail: f.guardian_email, status: f.status, players: JSON.parse(f.players), sentAt: f.sent_at, linkedUserId: f.linked_user_id, linkedAt: f.linked_at })),
		pendingConsent: hid ? await consentRequests(hid) : [],
		/** What this staff member may do here, so the page shows only those buttons. */
		can: { moderate: ['moderator', 'admin'].includes(role!), money: ['finance', 'admin'].includes(role!), admin: role === 'admin' }
	};
}

export async function accountActivity(user: SessionUser, userId: string, before?: unknown) {
	requireStaff(user);
	return readAudit({ userId, before: Number(before) || undefined, limit: 100 });
}

/** Emails we sent them and their in-app notifications (with what happened to their pushes). */
export async function communications(user: SessionUser, userId: string) {
	requireStaff(user);
	const u = await requireUserRow(userId);
	return {
		emails: await all<{ id: number; subject: string; status: string; error: string | null; created_at: string }>(
			'SELECT id, subject, status, error, created_at FROM email_log WHERE lower(to_email) = ? ORDER BY id DESC LIMIT 100',
			String(u.email).toLowerCase()
		),
		notifications: await all<{ kind: string; title: string; body: string; read_at: string | null; created_at: string }>(
			'SELECT kind, title, body, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100',
			userId
		),
		pushes: await all<{ platform: string; status: string; attempts: number; last_error: string | null; created_at: string }>(
			`SELECT o.platform, o.status, o.attempts, o.last_error, o.created_at FROM push_outbox o
			 WHERE o.device_token IN (SELECT token FROM devices WHERE user_id = ?) ORDER BY o.id DESC LIMIT 50`,
			userId
		),
		devices: await all<{ platform: string; updated_at: string }>('SELECT platform, updated_at FROM devices WHERE user_id = ?', userId)
	};
}

// ---------- Fixing an account ----------

export async function signOutEverywhere(user: SessionUser, userId: string) {
	requireStaff(user);
	await requireUserRow(userId);
	await destroyAllSessions(userId);
	await staffAudit(user, 'ops.signout', { kind: 'user', id: userId, subjectId: userId });
}

export async function resendVerification(user: SessionUser, userId: string, origin: string) {
	requireStaff(user);
	const u = await loadUser(userId);
	if (!u) throw notFound('Account not found');
	if (u.emailVerified) throw badRequest('Their email is already confirmed');
	await sendVerification(u, origin);
	await staffAudit(user, 'ops.resend_verification', { kind: 'user', id: userId, subjectId: userId });
}

export async function sendPasswordReset(user: SessionUser, userId: string, origin: string) {
	requireStaff(user);
	const u = await requireUserRow(userId);
	await requestPasswordReset(u.email, origin);
	await staffAudit(user, 'ops.password_reset', { kind: 'user', id: userId, subjectId: userId });
}

/** Someone signed up (or was invited) with the wrong address: move the account to the right one. */
export async function changeEmail(user: SessionUser, userId: string, email: unknown, origin: string) {
	requireStaff(user);
	const u = await requireUserRow(userId);
	if (!validEmail(email)) throw badRequest('Enter a valid email');
	const next = normalizeEmail(email);
	if (next === String(u.email).toLowerCase()) throw badRequest('That’s already their email');
	const taken = await get<{ id: string; name: string }>('SELECT id, name FROM users WHERE lower(email) = ?', next);
	if (taken) throw badRequest(`${next} already belongs to another account (${taken.name}). Move what’s needed between the two accounts instead.`);
	await run('UPDATE users SET email = ?, email_verified_at = NULL WHERE id = ?', next, userId);
	await run("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND kind IN ('verify_email','reset_password') AND used_at IS NULL", now(), userId);
	const fresh = (await loadUser(userId))!;
	await sendVerification(fresh, origin).catch((err) => console.error('[ops] verification email', err));
	await sendEmail({ to: u.email, subject: 'Somos Sports: your sign-in email changed', text: `Somos Sports support changed the email you sign in with to ${next}.\n\nIf you didn't ask for this, reply to this email.`, html: '' }).catch(() => {});
	await staffAudit(user, 'ops.email', { kind: 'user', id: userId, subjectId: userId }, { from: u.email, to: next });
}

/**
 * A player (and their roster spots, RSVPs, forms and unpaid dues) ended up in the wrong family:
 * move them to the right household. Their own login, if they have one, moves with them.
 */
export async function movePlayer(user: SessionUser, playerId: string, input: { householdId?: unknown; toUserId?: unknown; toEmail?: unknown }) {
	requireStaff(user);
	if (input.toEmail) input = { ...input, toUserId: await accountId(null, input.toEmail) };
	const p = await get<{ id: string; household_id: string; first_name: string; last_name: string }>('SELECT id, household_id, first_name, last_name FROM players WHERE id = ?', playerId);
	if (!p) throw notFound('Player not found');
	let target = str(input.householdId);
	if (!target && typeof input.toUserId === 'string') {
		const g = await get<{ household_id: string | null; player_id: string | null }>('SELECT household_id, player_id FROM users WHERE id = ?', input.toUserId);
		if (!g || g.player_id) throw badRequest('Choose a parent or guardian account');
		if (!g.household_id) {
			// A guardian with no family yet gets one.
			target = id('hh');
			await run('INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)', target, `${p.last_name} family`, now());
			await run('UPDATE users SET household_id = ? WHERE id = ?', target, input.toUserId);
		} else target = g.household_id;
	}
	if (!target || !(await get('SELECT 1 FROM households WHERE id = ?', target))) throw badRequest('Choose the family to move them to');
	if (target === p.household_id) throw badRequest('They’re already in that family');
	const from = p.household_id;
	await tx(async () => {
		await run('UPDATE players SET household_id = ? WHERE id = ?', target, playerId);
		await run('UPDATE users SET household_id = ? WHERE player_id = ?', target, playerId);
		// Unpaid dues for this player go with them; paid ones stay with the family that paid.
		await run("UPDATE payments SET household_id = ? WHERE player_id = ? AND household_id = ? AND status = 'due'", target, playerId, from);
		await run('UPDATE family_links SET household_id = ? WHERE household_id = ? AND NOT EXISTS (SELECT 1 FROM players WHERE household_id = ?)', target, from, from);
	});
	const subject = (await get<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL ORDER BY created_at LIMIT 1', target))?.id ?? null;
	const before = (await get<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL ORDER BY created_at LIMIT 1', from))?.id ?? null;
	await staffAudit(user, 'ops.move_player', { kind: 'player', id: playerId, subjectId: subject }, { player: `${p.first_name} ${p.last_name}`, fromHousehold: from, toHousehold: target });
	if (before) await staffAudit(user, 'ops.move_player', { kind: 'player', id: playerId, subjectId: before }, { player: `${p.first_name} ${p.last_name}`, fromHousehold: from, toHousehold: target });
}

/** A guardian joined the wrong family (accepted an invite meant for someone else): take them out of it. */
export async function detachGuardian(user: SessionUser, userId: string) {
	requireStaff(user);
	const u = await requireUserRow(userId);
	if (u.player_id) throw badRequest('This is a player login: move the player instead');
	if (!u.household_id) throw badRequest('They’re not in a family');
	const hid = id('hh');
	await run('INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)', hid, `${String(u.name).split(' ').slice(-1)[0]} family`, now());
	await run('UPDATE users SET household_id = ? WHERE id = ?', hid, userId);
	await run("UPDATE family_links SET status = 'invited', linked_user_id = NULL, linked_at = NULL WHERE linked_user_id = ?", userId);
	await staffAudit(user, 'ops.move_player', { kind: 'user', id: userId, subjectId: userId }, { detachedFrom: u.household_id });
}

/** Coaching or admin roles went to the wrong account: move them to the right one. */
export async function moveRole(user: SessionUser, input: { fromUserId?: unknown; toUserId?: unknown; toEmail?: unknown; scope?: unknown; scopeId?: unknown }) {
	requireStaff(user);
	const from = str(input.fromUserId);
	const to = await accountId(input.toUserId, input.toEmail);
	const scopeId = str(input.scopeId);
	if (!from || !to || from === to) throw badRequest('Choose both accounts');
	await requireUserRow(from);
	const toRow = await requireUserRow(to);
	const table = input.scope === 'team' ? 'team_staff' : input.scope === 'club' ? 'club_roles' : input.scope === 'org' ? 'org_roles' : null;
	const key = input.scope === 'team' ? 'team_id' : input.scope === 'club' ? 'club_id' : 'org_id';
	if (!table) throw badRequest('scope must be team, club or org');
	if (table === 'team_staff' && toRow.player_id && !toRow.household_id) throw badRequest('Players can’t be staff');
	const moved = await tx(async () => {
		const rows = await all<{ role: string }>(`SELECT role FROM ${table} WHERE user_id = ? AND ${key} = ?`, from, scopeId);
		if (!rows.length) throw badRequest('That account has no role there');
		for (const r of rows) await run(`INSERT INTO ${table} (${key}, user_id, role) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, scopeId, to, r.role);
		await run(`DELETE FROM ${table} WHERE user_id = ? AND ${key} = ?`, from, scopeId);
		return rows.map((r) => r.role);
	});
	await staffAudit(user, 'ops.move_role', { kind: String(input.scope), id: scopeId, subjectId: from }, { roles: moved, to });
	await staffAudit(user, 'ops.move_role', { kind: String(input.scope), id: scopeId, subjectId: to }, { roles: moved, from });
}

export async function fixFamilyLink(user: SessionUser, linkId: string, input: { email?: unknown }, origin: string) {
	requireStaff(user);
	const sentTo = await staffResendLink(user, linkId, input.email, origin);
	const subject = (await get<{ id: string }>('SELECT id FROM users WHERE lower(email) = ?', sentTo ?? ''))?.id ?? null;
	await staffAudit(user, 'ops.family_link', { kind: 'family_link', id: linkId, subjectId: subject }, { email: sentTo });
}

// ---------- Money ----------

export async function refundPayment(user: SessionUser, lineId: string) {
	requireStaff(user, 'money');
	const p = await get<{ household_id: string | null; paid_by: string | null; title: string; charged_cents: number | null; amount_cents: number }>(
		'SELECT p.household_id, p.paid_by, c.title, p.charged_cents, p.amount_cents FROM payments p JOIN charges c ON c.id = p.charge_id WHERE p.id = ?',
		lineId
	);
	if (!p) throw notFound('Payment not found');
	await refundLineNow(lineId);
	const subject = p.paid_by ?? (p.household_id ? (await get<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL LIMIT 1', p.household_id))?.id : null);
	await staffAudit(user, 'ops.refund', { kind: 'payment', id: lineId, subjectId: subject }, { title: p.title, cents: Number(p.charged_cents ?? p.amount_cents) });
}

export async function refundOrder(user: SessionUser, orderId: string) {
	requireStaff(user, 'money');
	const o = await get<{ buyer_user_id: string | null; buyer_email: string; charged_cents: number }>('SELECT buyer_user_id, buyer_email, charged_cents FROM ticket_orders WHERE id = ?', orderId);
	if (!o) throw notFound('Order not found');
	await refundOrderNow(orderId);
	const subject = o.buyer_user_id ?? (await get<{ id: string }>('SELECT id FROM users WHERE lower(email) = ?', o.buyer_email.toLowerCase()))?.id ?? null;
	await staffAudit(user, 'ops.refund', { kind: 'ticket_order', id: orderId, subjectId: subject }, { cents: Number(o.charged_cents) });
}

// ---------- Organizations and teams ----------

export async function payeeDetail(user: SessionUser, kind: string, payeeId: string) {
	requireStaff(user);
	if (kind !== 'org' && kind !== 'team') throw notFound('Not found');
	const row =
		kind === 'org'
			? await get<Record<string, any>>('SELECT id, name, city, kind, trust, trust_note, verified_at, created_at FROM organizations WHERE id = ?', payeeId)
			: await get<Record<string, any>>('SELECT t.id, t.name, t.season, t.sport, t.trust, t.trust_note, t.verified_at, t.created_at, c.name club FROM teams t LEFT JOIN clubs c ON c.id = t.club_id WHERE t.id = ?', payeeId);
	if (!row) throw notFound('Not found');
	const people =
		kind === 'org'
			? await all<{ id: string; name: string; email: string; role: string }>('SELECT u.id, u.name, u.email, r.role FROM org_roles r JOIN users u ON u.id = r.user_id WHERE r.org_id = ? ORDER BY r.role, u.name', payeeId)
			: await all<{ id: string; name: string; email: string; role: string }>('SELECT u.id, u.name, u.email, s.role FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = ? ORDER BY s.role, u.name', payeeId);
	const money = await all<{ status: string; n: number; cents: number }>(
		'SELECT status, COUNT(*) n, COALESCE(SUM(amount_cents - reversed_cents), 0) cents FROM payout_transfers WHERE payee_kind = ? AND payee_id = ? GROUP BY status',
		kind, payeeId
	);
	const account = await get<Record<string, any>>('SELECT stripe_account_id, details_submitted, payouts_enabled, disabled_reason, created_at FROM payout_accounts WHERE payee_kind = ? AND payee_id = ?', kind, payeeId);
	const refunds = await get<{ n: number }>(
		`SELECT (SELECT COUNT(*) FROM payments p JOIN charges c ON c.id = p.charge_id WHERE p.status = 'refunded' AND c.${kind === 'org' ? 'org_id' : 'team_id'} = ?)
		  + ${kind === 'org' ? "(SELECT COUNT(*) FROM ticket_orders o JOIN ticket_events e ON e.id = o.ticket_event_id WHERE o.status = 'refunded' AND e.org_id = ?)" : '0'} n`,
		...(kind === 'org' ? [payeeId, payeeId] : [payeeId])
	);
	return {
		kind,
		...row,
		people,
		payouts: Object.fromEntries(money.map((m) => [m.status, { count: Number(m.n), cents: Number(m.cents) }])),
		payoutAccount: account ?? null,
		refundCount: Number(refunds?.n ?? 0),
		disputes: await all<Record<string, any>>('SELECT id, amount_cents, reason, status, evidence_due_by, created_at FROM disputes WHERE payee_kind = ? AND payee_id = ? ORDER BY created_at DESC', kind, payeeId),
		reports: await all<Record<string, any>>("SELECT id, category, reason, status, created_at FROM reports WHERE target_kind = ? AND target_id = ? ORDER BY created_at DESC", kind, payeeId),
		ticketEvents:
			kind === 'org'
				? await all<Record<string, any>>(
						`SELECT e.id, e.title, e.starts_at, e.status, (SELECT COUNT(*) FROM ticket_orders o WHERE o.ticket_event_id = e.id AND o.status = 'paid') paid_orders
						 FROM ticket_events e WHERE e.org_id = ? ORDER BY e.starts_at DESC LIMIT 50`,
						payeeId
					)
				: [],
		venues: kind === 'org' ? await all<{ id: string; name: string }>('SELECT id, name FROM venues WHERE org_id = ? ORDER BY name', payeeId) : [],
		activity: await readAudit({ targetKind: kind, targetId: payeeId, limit: 100 })
	};
}

/** Anyone who collects money and has something staff should look at. */
export async function trustQueue(user: SessionUser) {
	requireStaff(user);
	return all<Record<string, any>>(
		`SELECT 'org' kind, o.id, o.name, o.trust, o.trust_note, o.verified_at, o.created_at,
		   (SELECT COUNT(*) FROM disputes d WHERE d.payee_kind = 'org' AND d.payee_id = o.id) disputes,
		   (SELECT COUNT(*) FROM reports r WHERE r.target_kind = 'org' AND r.target_id = o.id AND r.status = 'open') open_reports,
		   (SELECT COALESCE(SUM(amount_cents - reversed_cents), 0) FROM payout_transfers t WHERE t.payee_kind = 'org' AND t.payee_id = o.id AND t.status = 'held') held_cents
		 FROM organizations o
		 WHERE o.trust != 'normal' OR EXISTS (SELECT 1 FROM disputes d WHERE d.payee_kind = 'org' AND d.payee_id = o.id)
		   OR EXISTS (SELECT 1 FROM reports r WHERE r.target_kind = 'org' AND r.target_id = o.id AND r.status = 'open')
		   OR (o.verified_at IS NULL AND o.created_at > ? AND EXISTS (SELECT 1 FROM ticket_events e WHERE e.org_id = o.id AND e.status = 'on_sale'))
		 UNION ALL
		 SELECT 'team' kind, t.id, t.name, t.trust, t.trust_note, t.verified_at, t.created_at,
		   (SELECT COUNT(*) FROM disputes d WHERE d.payee_kind = 'team' AND d.payee_id = t.id) disputes,
		   (SELECT COUNT(*) FROM reports r WHERE r.target_kind = 'team' AND r.target_id = t.id AND r.status = 'open') open_reports,
		   (SELECT COALESCE(SUM(amount_cents - reversed_cents), 0) FROM payout_transfers x WHERE x.payee_kind = 'team' AND x.payee_id = t.id AND x.status = 'held') held_cents
		 FROM teams t
		 WHERE t.trust != 'normal' OR EXISTS (SELECT 1 FROM disputes d WHERE d.payee_kind = 'team' AND d.payee_id = t.id)
		   OR EXISTS (SELECT 1 FROM reports r WHERE r.target_kind = 'team' AND r.target_id = t.id AND r.status = 'open')
		 ORDER BY trust DESC, created_at DESC LIMIT 200`,
		new Date(Date.now() - 30 * 86400_000).toISOString()
	);
}

// ---------- Viewing the app as someone ----------

export async function startViewAs(user: SessionUser, userId: unknown, cookies: Cookies, secure: boolean) {
	requireStaff(user);
	const target = typeof userId === 'string' ? await loadUser(userId) : null;
	if (!target) throw notFound('Account not found');
	if (target.id === user.id) throw badRequest('That’s you');
	cookies.set(VIEW_AS_COOKIE, target.id, { path: '/', httpOnly: true, sameSite: 'strict', secure, maxAge: 3600 });
	await staffAudit(user, 'ops.view_as', { kind: 'user', id: target.id, subjectId: target.id });
	return { viewing: target.name };
}

export function stopViewAs(cookies: Cookies) {
	cookies.delete(VIEW_AS_COOKIE, { path: '/' });
}

// ---------- Parental consent (COPPA) ----------

async function consentRequests(householdId?: string) {
	const rows = await all<{ token_hash: string; user_id: string; guardian: string; guardian_email: string; data: string; expires_at: string; created_at: string }>(
		`SELECT a.token_hash, a.user_id, u.name guardian, u.email guardian_email, a.data, a.expires_at, a.created_at FROM auth_tokens a JOIN users u ON u.id = a.user_id
		 WHERE a.kind = 'consent' AND a.used_at IS NULL ${householdId ? 'AND u.household_id = ?' : ''} ORDER BY a.created_at DESC LIMIT 200`,
		...(householdId ? [householdId] : [])
	);
	const out = [];
	for (const r of rows) {
		const data = JSON.parse(r.data) as { playerId: string; email: string };
		const p = await get<{ first_name: string; last_name: string; consent_verified: number }>('SELECT first_name, last_name, consent_verified FROM players WHERE id = ?', data.playerId);
		if (!p) continue;
		out.push({
			playerId: data.playerId,
			player: `${p.first_name} ${p.last_name}`,
			childEmail: data.email,
			guardianId: r.user_id,
			guardian: r.guardian,
			guardianEmail: r.guardian_email,
			expired: r.expires_at < now(),
			createdAt: r.created_at,
			expiresAt: r.expires_at
		});
	}
	return out;
}

export async function consentQueue(user: SessionUser) {
	requireStaff(user);
	return consentRequests();
}

/** Send the guardian a fresh consent link for the same pending login (the old link stops working). */
export async function resendConsent(user: SessionUser, playerId: string, origin: string) {
	requireStaff(user);
	const row = await get<{ token_hash: string; user_id: string; data: string }>(
		"SELECT token_hash, user_id, data FROM auth_tokens WHERE kind = 'consent' AND used_at IS NULL AND (data::json->>'playerId') = ? ORDER BY created_at DESC LIMIT 1",
		playerId
	);
	if (!row) throw notFound('No consent request is waiting for this player');
	const guardian = await loadUser(row.user_id);
	const p = await get<{ first_name: string }>('SELECT first_name FROM players WHERE id = ?', playerId);
	if (!guardian || !p) throw notFound('Not found');
	const data = JSON.parse(row.data) as { playerId: string; email: string; passwordHash: string };
	await run("UPDATE auth_tokens SET used_at = ? WHERE kind = 'consent' AND used_at IS NULL AND (data::json->>'playerId') = ?", now(), playerId);
	const token = await issueToken(guardian.id, 'consent', data);
	await sendEmail(withLocale(await localeOf(guardian.id), () => consentRequest(guardian.email, guardian.name, p.first_name, data.email, `${origin}/consent/${token}`, `${origin}/privacy#children`)));
	await staffAudit(user, 'ops.consent_resend', { kind: 'player', id: playerId, subjectId: guardian.id });
}

// ---------- Data requests ----------

export async function exportAccount(user: SessionUser, userId: string) {
	requireStaff(user);
	const u = await loadUser(userId);
	if (!u) throw notFound('Account not found');
	await staffAudit(user, 'ops.export', { kind: 'user', id: userId, subjectId: userId });
	return exportData(u);
}

/** Delete an account at the person's request (they couldn't do it themselves). Admins only. */
export async function deleteAccountForUser(user: SessionUser, userId: string, confirmEmail: unknown) {
	requireStaff(user, 'admin');
	const u = await loadUser(userId);
	if (!u) throw notFound('Account not found');
	if (u.id === user.id) throw badRequest('Delete your own account from Settings');
	if (typeof confirmEmail !== 'string' || normalizeEmail(confirmEmail) !== u.email.toLowerCase()) throw badRequest('Type their email to confirm');
	// Written first: the account (and its id in this row) is about to go.
	await staffAudit(user, 'ops.delete_account', { kind: 'user', id: userId, subjectId: userId }, { email: u.email, name: u.name });
	await removeAccount(u);
}

// ---------- Staff ----------

export async function listStaff(user: SessionUser) {
	requireStaff(user);
	const rows = await all<{ user_id: string; name: string; email: string; role: StaffRole; created_at: string; added_by_name: string | null }>(
		'SELECT o.user_id, u.name, u.email, o.role, o.created_at, a.name added_by_name FROM ops_staff o JOIN users u ON u.id = o.user_id LEFT JOIN users a ON a.id = o.added_by ORDER BY u.name'
	);
	return { staff: rows, bootstrap: opsEmails(), roles: STAFF_ROLES, me: staffRole(user) };
}

/** Give someone a staff role (by their account email), change it, or take it away (role null). */
export async function setStaff(user: SessionUser, input: { email?: unknown; role?: unknown }) {
	requireStaff(user, 'admin');
	const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
	const target = await get<{ id: string; name: string }>('SELECT id, name FROM users WHERE lower(email) = ?', email);
	if (!target) throw badRequest('They need a Somos Sports account first (sign up with that email)');
	if (input.role === null || input.role === '') {
		if (target.id === user.id) throw badRequest('You can’t remove yourself');
		await run('DELETE FROM ops_staff WHERE user_id = ?', target.id);
	} else {
		const role = STAFF_ROLES.find((r) => r === input.role);
		if (!role) throw badRequest('Choose a role');
		await run('INSERT INTO ops_staff (user_id, role, added_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role', target.id, role, user.id, now());
	}
	await staffAudit(user, 'ops.staff', { kind: 'user', id: target.id, subjectId: target.id }, { role: input.role || null });
	return listStaff(user);
}

export async function staffLog(user: SessionUser, before?: unknown) {
	requireStaff(user);
	return readAudit({ staffOnly: true, before: Number(before) || undefined, limit: 200 });
}

// ---------- Home and health ----------

export async function opsHome(user: SessionUser) {
	requireStaff(user);
	const n = async (sql: string, ...p: (string | number)[]) => Number((await get<{ n: number }>(sql, ...p))?.n ?? 0);
	const day = new Date(Date.now() - 86400_000).toISOString();
	return {
		role: staffRole(user),
		queues: {
			reports: (await n("SELECT COUNT(*) n FROM reports WHERE status = 'open'")) + (await n("SELECT COUNT(*) n FROM message_reports WHERE status = 'open'")),
			urgentReports: await n("SELECT COUNT(*) n FROM reports WHERE status = 'open' AND category IN ('child_safety','fraud')"),
			imports: await n("SELECT COUNT(*) n FROM imports WHERE status IN ('submitted','processing')"),
			payoutFailures: await n("SELECT COUNT(*) n FROM payout_transfers WHERE status = 'failed'"),
			disputes: await n("SELECT COUNT(*) n FROM disputes WHERE status IN ('warning_needs_response','needs_response','warning_under_review','under_review')"),
			frozen: (await n("SELECT COUNT(*) n FROM organizations WHERE trust = 'frozen'")) + (await n("SELECT COUNT(*) n FROM teams WHERE trust = 'frozen'")),
			watched: (await n("SELECT COUNT(*) n FROM organizations WHERE trust = 'watch'")) + (await n("SELECT COUNT(*) n FROM teams WHERE trust = 'watch'")),
			consent: await n("SELECT COUNT(*) n FROM auth_tokens WHERE kind = 'consent' AND used_at IS NULL AND expires_at > ?", now()),
			suspended: await n('SELECT COUNT(*) n FROM users WHERE suspended_until > ?', now()),
			liveStreams: await n("SELECT COUNT(*) n FROM streams WHERE status = 'live'")
		},
		health: {
			pushBacklog: await n("SELECT COUNT(*) n FROM push_outbox WHERE status = 'pending'"),
			pushFailed24h: await n("SELECT COUNT(*) n FROM push_outbox WHERE status = 'failed' AND created_at > ?", day),
			emailFailed24h: await n("SELECT COUNT(*) n FROM email_log WHERE status = 'failed' AND created_at > ?", day),
			emailSent24h: await n("SELECT COUNT(*) n FROM email_log WHERE status IN ('sent','logged') AND created_at > ?", day),
			failedSignIns24h: await n("SELECT COUNT(*) n FROM audit_log WHERE action = 'POST /api/v1/auth/login' AND status >= 400 AND created_at > ?", day),
			rateLimited: await n('SELECT COUNT(*) n FROM rate_limits'),
			signups24h: await n('SELECT COUNT(*) n FROM users WHERE created_at > ?', day),
			ai: await aiSpend().catch(() => null)
		},
		recentFailedEmails: await all<{ to_email: string; subject: string; error: string | null; created_at: string }>(
			"SELECT to_email, subject, error, created_at FROM email_log WHERE status = 'failed' ORDER BY id DESC LIMIT 10"
		)
	};
}
