/**
 * Demo data for the Somos Sports staff console (/ops): staff accounts, reports to review, a
 * suspended parent, an organization on watch, a card dispute, failed emails and some history.
 * Development only (seed.ts never runs in production).
 */
import { all, get, run, now, id } from '../src/lib/server/db.ts';
import type { SessionUser } from '../src/lib/server/auth.ts';
import { signup } from '../src/lib/server/accounts.ts';

/** The named demo accounts tests rely on: reports and the suspension go to community parents instead. */
const CORE = "('ana','marco','leo','coach.dana','coach.sam','coach.riley','coach.priya','director','wei','ngozi','grace','ops','support','rec.admin')";

export type Signup = (input: Parameters<typeof signup>[0]) => Promise<SessionUser>;

export async function seedOps(opts: { password: string; signupDemo: Signup }) {
	const { signupDemo, password } = opts;
	const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
	const user = async (local: string) => (await get<{ id: string; name: string }>('SELECT id, name FROM users WHERE email = ?', `${local}@demo.somossports.com`))!;

	// --- Staff ---
	const ops = await signupDemo({ name: 'Riley Ops', email: 'ops@demo.somossports.com', password });
	const support = await signupDemo({ name: 'Casey Support', email: 'support@demo.somossports.com', password });
	await run("INSERT INTO ops_staff (user_id, role, created_at) VALUES (?, 'admin', ?)", ops.id, now());
	await run("INSERT INTO ops_staff (user_id, role, added_by, created_at) VALUES (?, 'support', ?, ?)", support.id, ops.id, now());
	// The Somos Sports team's own logins (demo password, development only).
	for (const [name, email] of [['Chris', 'chris@somossports.com'], ['Daysi', 'daysi@somossports.com']]) {
		const u = await signupDemo({ name, email, password });
		await run("INSERT INTO ops_staff (user_id, role, added_by, created_at) VALUES (?, 'admin', ?, ?)", u.id, ops.id, now());
	}

	const ana = await user('ana');
	const wei = await user('wei');
	const dana = await user('coach.dana');
	const org = (await get<{ id: string; name: string }>('SELECT id, name FROM organizations ORDER BY created_at LIMIT 1'))!;
	const team = (await get<{ id: string; name: string; season: string }>("SELECT id, name, season FROM teams WHERE name = 'Thunder'")) ??
		(await get<{ id: string; name: string; season: string }>('SELECT id, name, season FROM teams ORDER BY created_at LIMIT 1'))!;
	// A parent from the wider community to be the subject of reports.
	const parent = (await get<{ id: string; name: string }>(
		`SELECT id, name FROM users WHERE split_part(email, '@', 1) NOT IN ${CORE} AND player_id IS NULL AND household_id IS NOT NULL ORDER BY created_at LIMIT 1`
	)) ?? wei;

	// --- Reports ---
	const report = (r: { kind: string; target: string; label: string; subject: string | null; category: string; reason: string; by: string; hours: number }) =>
		run(
			'INSERT INTO reports (id, target_kind, target_id, target_label, subject_id, category, reason, reporter_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
			id('rep'), r.kind, r.target, r.label, r.subject, r.category, r.reason, r.by, ago(r.hours)
		);
	await report({ kind: 'user', target: parent.id, label: parent.name, subject: parent.id, category: 'abuse', reason: 'Keeps sending my son messages after games telling him he’s the reason they lost. He’s 12.', by: ana.id, hours: 5 });
	await report({ kind: 'user', target: parent.id, label: parent.name, subject: parent.id, category: 'abuse', reason: 'Yelled at the ref and other parents in the team chat again.', by: dana.id, hours: 30 });
	await report({ kind: 'org', target: org.id, label: org.name, subject: null, category: 'fraud', reason: 'I paid $85 registration and was told by the city that this isn’t their league. Is this real?', by: wei.id, hours: 2 });
	await report({ kind: 'team', target: team.id, label: `${team.name} (${team.season})`, subject: null, category: 'spam', reason: 'Team description is advertising a sports betting site.', by: ana.id, hours: 50 });
	// A reported chat message, with the room around it.
	const msg = await get<{ id: string; sender_id: string }>(
		"SELECT m.id, m.sender_id FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.kind != 'direct' AND m.sender_id IS NOT NULL AND m.sender_id != ? ORDER BY m.seq DESC LIMIT 1",
		ana.id
	);
	if (msg)
		await run("INSERT INTO message_reports (id, message_id, reporter_id, reason, category, created_at) VALUES (?, ?, ?, ?, 'abuse', ?)", id('rpt'), msg.id, ana.id, 'This felt like it was aimed at one of the kids.', ago(8));
	// One already handled, for the Handled tab.
	await run(
		"INSERT INTO reports (id, target_kind, target_id, target_label, subject_id, category, reason, reporter_id, status, resolved_by, resolved_at, resolution, created_at) VALUES (?, 'user', ?, ?, ?, 'spam', ?, ?, 'dismissed', ?, ?, ?, ?)",
		id('rep'), dana.id, 'Dana Brooks', dana.id, 'Coach keeps posting the fundraiser link.', wei.id, ops.id, ago(70), 'dismissed: Team fundraiser, allowed.', ago(96)
	);

	// --- A suspended parent and an organization on watch ---
	const suspended = (await get<{ id: string }>(
		`SELECT id FROM users WHERE split_part(email, '@', 1) NOT IN ${CORE} AND player_id IS NULL AND household_id IS NOT NULL AND id != ? ORDER BY created_at LIMIT 1`,
		parent.id
	))?.id;
	if (suspended)
		await run('UPDATE users SET suspended_until = ?, suspended_reason = ? WHERE id = ?', new Date(Date.now() + 5 * 86400_000).toISOString(), 'Repeated insults toward coaches in team chat.', suspended);
	await run("UPDATE organizations SET trust = 'watch', trust_note = 'New, selling tickets, one fraud report' WHERE id = ?", org.id);

	// --- A card dispute on one of the organization's payments ---
	const paid = await get<{ id: string; amount_cents: number }>(
		"SELECT p.id, p.amount_cents FROM payments p JOIN charges c ON c.id = p.charge_id WHERE p.status = 'paid' ORDER BY p.paid_at DESC LIMIT 1"
	);
	await run(
		`INSERT INTO disputes (id, stripe_charge_id, amount_cents, reason, status, evidence_due_by, source_kind, source_id, payee_kind, payee_id, created_at, updated_at)
		 VALUES (?, ?, ?, 'fraudulent', 'needs_response', ?, ?, ?, 'org', ?, ?, ?)`,
		'dp_demo' + id('').slice(1, 12), 'ch_demo' + id('').slice(1, 12), paid ? Number(paid.amount_cents) : 8500,
		new Date(Date.now() + 2 * 86400_000).toISOString(), paid ? 'payment' : null, paid?.id ?? null, org.id, ago(20), ago(20)
	);

	// --- Email trouble ---
	await run("INSERT INTO email_log (to_email, subject, status, error, created_at) VALUES (?, 'Confirm your email for Somos Sports', 'failed', 'Email send failed (422): invalid recipient', ?)", 'marco.rivera@exmaple.com', ago(3));
	await run("INSERT INTO email_log (to_email, subject, status, error, created_at) VALUES (?, 'Thunder added Mia to Thunder on Somos Sports', 'failed', 'Email send failed (429): rate limited', ?)", 'ana@demo.somossports.com', ago(26));

	// --- Some history: what people did, and staff actions ---
	const log = (actor: { id: string; name: string } | null, action: string, opts: { staff?: boolean; kind?: string; target?: string; subject?: string; detail?: object; status?: number; hours: number; client?: string }) =>
		run(
			'INSERT INTO audit_log (actor_id, actor_name, staff, action, target_kind, target_id, subject_id, detail, status, ip, client, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
			actor?.id ?? null, actor?.name ?? null, opts.staff ? 1 : 0, action, opts.kind ?? null, opts.target ?? null, opts.subject ?? actor?.id ?? null,
			opts.detail ? JSON.stringify(opts.detail) : null, opts.status ?? 200, '203.0.113.24', opts.client ?? 'web', ago(opts.hours)
		);
	await log(ana, 'POST /api/v1/auth/login', { kind: 'account', detail: { email: 'ana@demo.somossports.com', password: '[hidden]' }, hours: 72, client: 'ios' });
	await log(ana, 'POST /api/v1/auth/login', { kind: 'account', detail: { email: 'ana@demo.somossports.com', password: '[hidden]' }, status: 401, hours: 48.2 });
	await log(ana, 'POST /api/v1/auth/login', { kind: 'account', detail: { email: 'ana@demo.somossports.com', password: '[hidden]' }, hours: 48, client: 'web' });
	await log(ana, 'POST /api/v1/channels/[id]/messages', { kind: 'channel', target: 'ch_demo', detail: { body: '[42 characters]' }, hours: 30, client: 'ios' });
	await log(ana, 'PUT /api/v1/events/[id]/rsvp', { kind: 'event', target: 'evt_demo', detail: { playerId: 'ply_demo', status: 'yes' }, hours: 26, client: 'ios' });
	await log(ana, 'POST /api/v1/reports', { kind: 'report', detail: { targetKind: 'user', category: 'abuse', reason: '[96 characters]' }, hours: 5 });
	await log(dana, 'POST /api/v1/teams/[id]/charges', { kind: 'team', target: team.id, detail: { title: 'Spring dues', amountCents: 12000 }, hours: 100 });
	await log(ops, 'ops.trust', { staff: true, kind: 'org', target: org.id, detail: { trust: 'watch' }, hours: 1 });
	if (suspended) await log(ops, 'ops.suspend', { staff: true, kind: 'user', target: suspended, subject: suspended, detail: { days: 5 }, hours: 4 });
	await log(support, 'ops.resend_verification', { staff: true, kind: 'user', target: ana.id, subject: ana.id, hours: 60 });

	return { staff: ['chris@somossports.com (admin)', 'daysi@somossports.com (admin)', `ops@demo.somossports.com (admin)`, `support@demo.somossports.com (support)`], reports: (await all('SELECT id FROM reports')).length };
}
