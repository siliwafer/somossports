/**
 * Payouts: getting organizations, clubs and teams the money they collected.
 *
 *  - Card payments land in the Somos Sports Stripe account (payments.ts,
 *    tickets.ts). Each one records what it owes the team or organization that
 *    asked for it: the price, never our fee or card processing.
 *  - A payee connects a Stripe Express account (org admins, club owners and
 *    treasurers, head coaches). Stripe collects and verifies who they are and
 *    their bank account; we never see or store any of it. A team without its
 *    own account is paid through its club's, when the club has one.
 *  - Once the account can take transfers, what it's owed is sent with a Stripe
 *    transfer tied to the original card charge (source_transaction), so it
 *    goes out even before those funds settle in our balance. Stripe pays it to
 *    their bank on their payout schedule.
 *  - Money waits ("held") until the payee connects. Ticket sales also wait
 *    until the event starts, so a cancelled event can be refunded in full.
 *    An hourly sweep sends anything that's become sendable and retries
 *    failures.
 *  - A refund in Stripe (charge.refunded) takes the payee's share back: a
 *    transfer reversal if it was sent, or less to send if it hadn't been.
 *  - Without Stripe keys, development servers connect a pretend account and
 *    "send" transfers without moving money.
 */
import { all, get, run, now, id } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { clubRoles, teamStaffRole } from './policy.ts';
import { orgRoles } from './orgs.ts';
import { notify } from './notify.ts';
import { tl } from './locale.ts';
import { isOps } from './imports.ts';
import { money, paymentProvider, stripe } from './payments.ts';
import type { PayeeKind, PayoutAccount, PayoutStatus, PayoutTransfer } from '../types.ts';

const KINDS: PayeeKind[] = ['org', 'club', 'team'];
const TEST_ACCOUNT = 'acct_test_';
const MAX_ATTEMPTS = 8;

interface AccountRow {
	payee_kind: PayeeKind;
	payee_id: string;
	stripe_account_id: string;
	details_submitted: number;
	transfers_active: number;
	payouts_enabled: number;
	currently_due: string | null;
	disabled_reason: string | null;
	updated_at: string;
}

interface TransferRow {
	id: string;
	source_kind: 'payment' | 'ticket_order';
	source_id: string;
	payee_kind: 'org' | 'team';
	payee_id: string;
	title: string;
	amount_cents: number;
	checkout_id: string | null;
	stripe_charge_id: string | null;
	status: 'held' | 'sent' | 'failed' | 'reversed';
	hold_until: string | null;
	recipient_kind: string | null;
	recipient_id: string | null;
	stripe_transfer_id: string | null;
	reversed_cents: number;
	attempts: number;
	created_at: string;
	sent_at: string | null;
}

export function payeeKind(v: unknown): PayeeKind {
	if (!KINDS.includes(v as PayeeKind)) throw notFound('Not found');
	return v as PayeeKind;
}

const TABLE: Record<PayeeKind, string> = { org: 'organizations', club: 'clubs', team: 'teams' };
const PAGE: Record<PayeeKind, string> = { org: '/orgs/', club: '/club/', team: '/teams/' };

async function payeeName(kind: PayeeKind, payeeId: string) {
	const r = await get<{ name: string }>(`SELECT name FROM ${TABLE[kind]} WHERE id = ?`, payeeId);
	if (!r) throw notFound('Not found');
	return r.name;
}

/** Org admins, club owners and treasurers, and a team's head coach connect where the money goes. */
export async function canManagePayee(user: SessionUser, kind: PayeeKind, payeeId: string) {
	if (kind === 'org') return (await orgRoles(user.id, payeeId)).includes('admin');
	if (kind === 'club') return (await clubRoles(user.id, payeeId)).some((r) => r === 'owner' || r === 'treasurer');
	return (await teamStaffRole(user.id, payeeId)) === 'coach';
}

async function canViewPayee(user: SessionUser, kind: PayeeKind, payeeId: string) {
	if (kind === 'org') return (await orgRoles(user.id, payeeId)).includes('admin');
	if (kind === 'club') return (await clubRoles(user.id, payeeId)).length > 0;
	return !!(await teamStaffRole(user.id, payeeId));
}

/** Who gets told about payouts: the same people who can connect. */
async function managers(kind: PayeeKind, payeeId: string) {
	const sql = {
		org: "SELECT user_id FROM org_roles WHERE org_id = ? AND role = 'admin'",
		club: "SELECT user_id FROM club_roles WHERE club_id = ? AND role IN ('owner','treasurer')",
		team: "SELECT user_id FROM team_staff WHERE team_id = ? AND role = 'coach'"
	}[kind];
	return (await all<{ user_id: string }>(sql, payeeId)).map((r) => r.user_id);
}

const accountRow = (kind: PayeeKind, payeeId: string) => get<AccountRow>('SELECT * FROM payout_accounts WHERE payee_kind = ? AND payee_id = ?', kind, payeeId);

function statusOf(a: AccountRow | undefined): PayoutStatus {
	if (!a) return 'none';
	const due = a.currently_due ? (JSON.parse(a.currently_due) as string[]) : [];
	if (!a.details_submitted) return 'onboarding';
	if (a.transfers_active && a.payouts_enabled && !due.length) return 'ready';
	if (due.length || a.disabled_reason) return 'action';
	return 'pending';
}

/** Where a payee's money goes right now: its own account, a team's club's, or nowhere yet. */
async function recipientFor(kind: 'org' | 'team', payeeId: string): Promise<{ kind: PayeeKind; id: string; account: string } | null> {
	const own = await accountRow(kind, payeeId);
	if (own?.transfers_active) return { kind, id: payeeId, account: own.stripe_account_id };
	if (kind === 'team') {
		const t = await get<{ club_id: string | null }>('SELECT club_id FROM teams WHERE id = ?', payeeId);
		if (t?.club_id && !own) {
			const club = await accountRow('club', t.club_id);
			if (club?.transfers_active) return { kind: 'club', id: t.club_id, account: club.stripe_account_id };
		}
	}
	return null;
}

// ---------- What payees are owed ----------

/** A card payment came in: record what the team or organization is owed, and send it if we can. */
export async function recordPaymentEarning(paymentId: string) {
	const p = await get<{ amount_cents: number; checkout_id: string | null; method: string; title: string; team_id: string | null; org_id: string | null; payer: string | null }>(
		`SELECT p.amount_cents, p.checkout_id, p.method, c.title, c.team_id, c.org_id, COALESCE(h.name, pt.name) payer
		 FROM payments p JOIN charges c ON c.id = p.charge_id LEFT JOIN households h ON h.id = p.household_id LEFT JOIN teams pt ON pt.id = p.payer_team_id
		 WHERE p.id = ? AND p.status = 'paid' AND p.method IN ('card','test')`,
		paymentId
	);
	if (!p) return;
	const payee = p.team_id ? { kind: 'team' as const, id: p.team_id } : p.org_id ? { kind: 'org' as const, id: p.org_id } : null;
	if (!payee) return;
	await recordEarning({ sourceKind: 'payment', sourceId: paymentId, payee, title: p.payer ? `${p.title} · ${p.payer}` : p.title, amountCents: Number(p.amount_cents), checkoutId: p.checkout_id, holdUntil: null });
}

/** A ticket order was paid: the organization is owed the price of the tickets it kept, after the event starts. */
export async function recordTicketEarning(orderId: string) {
	const o = await get<{ checkout_id: string | null; method: string; org_id: string; title: string; starts_at: string }>(
		`SELECT o.checkout_id, o.method, e.org_id, e.title, e.starts_at FROM ticket_orders o JOIN ticket_events e ON e.id = o.ticket_event_id
		 WHERE o.id = ? AND o.status = 'paid' AND o.method IN ('card','test')`,
		orderId
	);
	if (!o) return;
	const sold = await get<{ c: number }>("SELECT COALESCE(SUM(price_cents), 0)::int c FROM ticket_items WHERE order_id = ? AND status = 'sold'", orderId);
	const amount = Number(sold?.c ?? 0);
	if (amount <= 0) return;
	await recordEarning({ sourceKind: 'ticket_order', sourceId: orderId, payee: { kind: 'org', id: o.org_id }, title: `${o.title} · tickets`, amountCents: amount, checkoutId: o.checkout_id, holdUntil: o.starts_at });
}

async function recordEarning(e: { sourceKind: 'payment' | 'ticket_order'; sourceId: string; payee: { kind: 'org' | 'team'; id: string }; title: string; amountCents: number; checkoutId: string | null; holdUntil: string | null }) {
	const wasHolding = await get("SELECT 1 FROM payout_transfers WHERE payee_kind = ? AND payee_id = ? AND status = 'held'", e.payee.kind, e.payee.id);
	const transferId = id('ptr');
	const res = await run(
		`INSERT INTO payout_transfers (id, source_kind, source_id, payee_kind, payee_id, title, amount_cents, checkout_id, hold_until, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (source_kind, source_id) DO NOTHING`,
		transferId,
		e.sourceKind,
		e.sourceId,
		e.payee.kind,
		e.payee.id,
		e.title.slice(0, 200),
		e.amountCents,
		e.checkoutId,
		e.holdUntil,
		now()
	);
	if (!res.changes) return;
	const to = await recipientFor(e.payee.kind, e.payee.id);
	if (to) {
		await sendTransfer(transferId).catch((err) => console.error('[payouts] send', transferId, err));
		return;
	}
	// The first money waiting for someone who hasn't connected: tell them how to get it.
	if (!wasHolding) {
		await notify(await managers(e.payee.kind, e.payee.id), {
			kind: 'payment',
			title: tl('Set up payouts to get paid'),
			body: tl('{0} came in for {1}. Connect a bank account and we’ll send it, and everything after it.', [money(e.amountCents), await payeeName(e.payee.kind, e.payee.id)]),
			path: `${PAGE[e.payee.kind]}${e.payee.id}`
		});
	}
}

/**
 * Card payments a hook missed: record what they owe. Only payments since payouts were switched on
 * (when this migration ran), since money collected before then may already have been settled by
 * hand. PAYOUTS_BACKFILL_SINCE (an ISO date) reaches further back, deliberately.
 */
export async function backfillEarnings() {
	const since =
		process.env.PAYOUTS_BACKFILL_SINCE?.trim() ||
		(await get<{ applied_at: string }>('SELECT applied_at FROM schema_migrations WHERE version = 22'))?.applied_at ||
		now();
	const lines = await all<{ id: string }>(
		"SELECT p.id FROM payments p WHERE p.status = 'paid' AND p.method IN ('card','test') AND p.paid_at >= ? AND NOT EXISTS (SELECT 1 FROM payout_transfers t WHERE t.source_kind = 'payment' AND t.source_id = p.id)",
		since
	);
	for (const l of lines) await recordPaymentEarning(l.id);
	const orders = await all<{ id: string }>(
		"SELECT o.id FROM ticket_orders o WHERE o.status = 'paid' AND o.method IN ('card','test') AND o.paid_at >= ? AND NOT EXISTS (SELECT 1 FROM payout_transfers t WHERE t.source_kind = 'ticket_order' AND t.source_id = o.id)",
		since
	);
	for (const o of orders) await recordTicketEarning(o.id);
}

// ---------- Sending ----------

/** The card charge behind a Checkout session, so the transfer can draw on it before it settles. */
async function chargeFor(checkoutId: string) {
	const s = await stripe<{ payment_intent: { latest_charge: string | null } | null }>('GET', `/checkout/sessions/${checkoutId}?expand[]=payment_intent`);
	return s.payment_intent?.latest_charge ?? null;
}

/** Send one held (or failed) transfer if its payee can take it. Returns whether it was sent. */
export async function sendTransfer(transferId: string): Promise<boolean> {
	const t = await get<TransferRow>('SELECT * FROM payout_transfers WHERE id = ?', transferId);
	if (!t || (t.status !== 'held' && t.status !== 'failed')) return false;
	// A cancelled event's money stays put until it's refunded.
	if (t.source_kind === 'ticket_order' && (await get("SELECT 1 FROM ticket_orders o JOIN ticket_events e ON e.id = o.ticket_event_id WHERE o.id = ? AND e.status = 'cancelled'", t.source_id))) return false;
	if (t.hold_until && Date.parse(t.hold_until) > Date.now()) return false;
	// Frozen by staff (fraud review): held until they unfreeze it or refund it.
	if (await (await import('./trust.ts')).payeeFrozen(t.payee_kind, t.payee_id)) return false;
	const amount = Number(t.amount_cents) - Number(t.reversed_cents);
	if (amount <= 0) {
		await run("UPDATE payout_transfers SET status = 'reversed' WHERE id = ?", t.id);
		return false;
	}
	const to = await recipientFor(t.payee_kind, t.payee_id);
	if (!to) return false;
	const provider = paymentProvider();
	try {
		let transferRef: string;
		if (to.account.startsWith(TEST_ACCOUNT)) {
			// Development: nothing moves.
			if (provider !== 'test') throw new Error('Pretend account on a server with real payments');
			transferRef = `tr_test_${t.id}`;
		} else {
			if (provider !== 'stripe') return false;
			if (!t.checkout_id) throw new Error('No card payment to transfer from');
			const charge = t.stripe_charge_id ?? (await chargeFor(t.checkout_id));
			if (!charge) throw new Error('The card charge isn’t there yet');
			if (!t.stripe_charge_id) await run('UPDATE payout_transfers SET stripe_charge_id = ? WHERE id = ?', charge, t.id);
			const tr = await stripe<{ id: string }>(
				'POST',
				'/transfers',
				{
					amount: String(amount),
					currency: 'usd',
					destination: to.account,
					source_transaction: charge,
					transfer_group: t.source_id,
					description: t.title,
					'metadata[payout_transfer_id]': t.id,
					'metadata[source]': `${t.source_kind}:${t.source_id}`
				},
				// Same transfer, same key: a retry or a second sweep can't pay twice.
				{ idempotencyKey: `payout-${t.id}-${amount}` }
			);
			transferRef = tr.id;
		}
		await run(
			"UPDATE payout_transfers SET status = 'sent', stripe_transfer_id = ?, recipient_kind = ?, recipient_id = ?, sent_at = ?, error = NULL, attempts = attempts + 1 WHERE id = ? AND status IN ('held','failed')",
			transferRef,
			to.kind,
			to.id,
			now(),
			t.id
		);
		return true;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		await run("UPDATE payout_transfers SET status = 'failed', error = ?, attempts = attempts + 1 WHERE id = ?", message.slice(0, 500), t.id);
		console.error('[payouts] transfer failed', t.id, message);
		return false;
	}
}

/** Hourly: record anything missed, then send what's sendable and retry what failed. */
export async function sweepPayouts() {
	if (!paymentProvider()) return;
	await backfillEarnings();
	const open = await all<{ id: string }>(
		"SELECT id FROM payout_transfers WHERE (status = 'held' OR (status = 'failed' AND attempts < ?)) AND (hold_until IS NULL OR hold_until <= ?) ORDER BY created_at",
		MAX_ATTEMPTS,
		now()
	);
	for (const t of open) await sendTransfer(t.id);
}

/** Send everything waiting for this payee (it just became ready). A club also unblocks its teams. */
async function sendHeldFor(kind: PayeeKind, payeeId: string) {
	const rows =
		kind === 'club'
			? await all<{ id: string }>(
					"SELECT t.id FROM payout_transfers t JOIN teams tm ON tm.id = t.payee_id WHERE t.payee_kind = 'team' AND tm.club_id = ? AND t.status IN ('held','failed')",
					payeeId
				)
			: await all<{ id: string }>("SELECT id FROM payout_transfers WHERE payee_kind = ? AND payee_id = ? AND status IN ('held','failed')", kind, payeeId);
	for (const r of rows) await sendTransfer(r.id);
}

// ---------- Connecting an account ----------

interface StripeAccount {
	id: string;
	details_submitted: boolean;
	payouts_enabled: boolean;
	capabilities?: { transfers?: string };
	requirements?: { currently_due?: string[]; disabled_reason?: string | null };
	metadata?: { payee_kind?: string; payee_id?: string };
}

/** Save what Stripe says about an account; when it becomes able to take transfers, send what's waiting. */
export async function applyStripeAccount(a: StripeAccount) {
	const before = await get<AccountRow>('SELECT * FROM payout_accounts WHERE stripe_account_id = ?', a.id);
	if (!before) return;
	const active = a.capabilities?.transfers === 'active' ? 1 : 0;
	await run(
		'UPDATE payout_accounts SET details_submitted = ?, transfers_active = ?, payouts_enabled = ?, currently_due = ?, disabled_reason = ?, updated_at = ? WHERE stripe_account_id = ?',
		a.details_submitted ? 1 : 0,
		active,
		a.payouts_enabled ? 1 : 0,
		JSON.stringify(a.requirements?.currently_due ?? []),
		a.requirements?.disabled_reason ?? null,
		now(),
		a.id
	);
	if (active && !before.transfers_active) {
		await notify(await managers(before.payee_kind, before.payee_id), {
			kind: 'payment',
			title: tl('Payouts are on'),
			body: tl('Card payments to {0} now go to your bank account.', [await payeeName(before.payee_kind, before.payee_id)]),
			path: `${PAGE[before.payee_kind]}${before.payee_id}`
		});
		await sendHeldFor(before.payee_kind, before.payee_id);
	}
}

async function refreshAccount(kind: PayeeKind, payeeId: string) {
	const a = await accountRow(kind, payeeId);
	if (!a || a.stripe_account_id.startsWith(TEST_ACCOUNT) || paymentProvider() !== 'stripe') return;
	await applyStripeAccount(await stripe<StripeAccount>('GET', `/accounts/${a.stripe_account_id}`));
}

/** Start (or pick up) connecting a bank account. Returns the Stripe page to send them to. */
export async function startOnboarding(user: SessionUser, kind: PayeeKind, payeeId: string, base: string): Promise<{ url: string }> {
	if (!(await canManagePayee(user, kind, payeeId))) throw forbidden(kind === 'org' ? 'Only organization admins can set up payouts' : kind === 'club' ? 'Only club owners and treasurers can set up payouts' : 'Only the head coach can set up payouts');
	const name = await payeeName(kind, payeeId);
	const back = `${base}${PAGE[kind]}${payeeId}`;
	const provider = paymentProvider();
	if (!provider) throw badRequest('Payments aren’t set up on this server yet');
	let a = await accountRow(kind, payeeId);
	if (provider === 'test') {
		// Development: a pretend account that's ready straight away.
		if (!a) {
			await run(
				`INSERT INTO payout_accounts (payee_kind, payee_id, stripe_account_id, details_submitted, transfers_active, payouts_enabled, currently_due, created_by, created_at, updated_at)
				 VALUES (?, ?, ?, 1, 1, 1, '[]', ?, ?, ?)`,
				kind,
				payeeId,
				`${TEST_ACCOUNT}${kind}_${payeeId}`,
				user.id,
				now(),
				now()
			);
			await sendHeldFor(kind, payeeId);
		}
		return { url: `${back}?payouts=connected` };
	}
	if (!a) {
		const created = await stripe<StripeAccount>(
			'POST',
			'/accounts',
			{
				type: 'express',
				country: 'US',
				'capabilities[transfers][requested]': 'true',
				'business_profile[name]': name,
				'business_profile[product_description]': kind === 'org' ? 'Youth sports league and event fees' : 'Youth sports team dues and fees',
				'business_profile[mcc]': '7941',
				'settings[payouts][schedule][interval]': 'weekly',
				'settings[payouts][schedule][weekly_anchor]': 'monday',
				'metadata[payee_kind]': kind,
				'metadata[payee_id]': payeeId
			},
			// Two taps at once mustn't make two accounts.
			{ idempotencyKey: `payee-${kind}-${payeeId}` }
		);
		await run(
			`INSERT INTO payout_accounts (payee_kind, payee_id, stripe_account_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
			 ON CONFLICT (payee_kind, payee_id) DO NOTHING`,
			kind,
			payeeId,
			created.id,
			user.id,
			now(),
			now()
		);
		a = (await accountRow(kind, payeeId))!;
	}
	const link = await stripe<{ url: string }>('POST', '/account_links', {
		account: a.stripe_account_id,
		type: 'account_onboarding',
		refresh_url: `${base}/payouts/return?kind=${kind}&id=${payeeId}&again=1`,
		return_url: `${base}/payouts/return?kind=${kind}&id=${payeeId}`
	});
	return { url: link.url };
}

/** Back from Stripe: check where the account stands, then say where to go next. */
export async function onboardingReturned(user: SessionUser, kind: PayeeKind, payeeId: string, again: boolean, base: string) {
	if (!(await canManagePayee(user, kind, payeeId))) throw forbidden();
	// The link expired or was reused: Stripe wants a fresh one.
	if (again) return (await startOnboarding(user, kind, payeeId, base)).url;
	await refreshAccount(kind, payeeId);
	return `${PAGE[kind]}${payeeId}?payouts=returned`;
}

/** Stripe's Express dashboard for this account: payouts, bank details, tax forms. */
export async function payoutDashboard(user: SessionUser, kind: PayeeKind, payeeId: string, base: string): Promise<{ url: string }> {
	if (!(await canManagePayee(user, kind, payeeId))) throw forbidden();
	const a = await accountRow(kind, payeeId);
	if (!a) throw badRequest('Set up payouts first');
	if (a.stripe_account_id.startsWith(TEST_ACCOUNT)) return { url: `${base}${PAGE[kind]}${payeeId}` };
	if (!a.details_submitted) return startOnboarding(user, kind, payeeId, base);
	return stripe<{ url: string }>('POST', `/accounts/${a.stripe_account_id}/login_links`);
}

// ---------- What payees see ----------

const transferDto = async (t: TransferRow, payee: { kind: PayeeKind; id: string }): Promise<PayoutTransfer> => ({
	id: t.id,
	title: t.title,
	amountCents: Number(t.amount_cents) - Number(t.reversed_cents),
	status: t.status,
	holdUntil: t.hold_until && Date.parse(t.hold_until) > Date.now() ? t.hold_until : null,
	createdAt: t.created_at,
	sentAt: t.sent_at,
	recipient: t.recipient_kind && (t.recipient_kind !== payee.kind || t.recipient_id !== payee.id) ? await payeeName(t.recipient_kind as PayeeKind, t.recipient_id!).catch(() => null) : null
});

export async function payoutAccount(user: SessionUser, kind: PayeeKind, payeeId: string): Promise<PayoutAccount> {
	const name = await payeeName(kind, payeeId);
	if (!(await canViewPayee(user, kind, payeeId))) throw notFound('Not found');
	let a = await accountRow(kind, payeeId);
	// Waiting on Stripe: look again in case the webhook hasn't come (at most once a minute).
	if (a && statusOf(a) !== 'ready' && Date.now() - Date.parse(a.updated_at) > 60_000) {
		await refreshAccount(kind, payeeId).catch((err) => console.error('[payouts] refresh', err));
		a = await accountRow(kind, payeeId);
	}
	let viaClub: PayoutAccount['viaClub'] = null;
	if (kind === 'team' && !a) {
		const t = await get<{ club_id: string | null; club: string | null }>('SELECT t.club_id, c.name club FROM teams t LEFT JOIN clubs c ON c.id = t.club_id WHERE t.id = ?', payeeId);
		const club = t?.club_id ? await accountRow('club', t.club_id) : undefined;
		if (t?.club_id && club) viaClub = { id: t.club_id, name: t.club!, status: statusOf(club) };
	}
	// What this payee earned, plus (for a club) what its teams sent through it.
	const rows =
		kind === 'club'
			? await all<TransferRow>(
					`SELECT t.* FROM payout_transfers t LEFT JOIN teams tm ON tm.id = t.payee_id AND t.payee_kind = 'team'
					 WHERE (t.recipient_kind = 'club' AND t.recipient_id = ?) OR (tm.club_id = ? AND t.status IN ('held','failed') AND NOT EXISTS (SELECT 1 FROM payout_accounts pa WHERE pa.payee_kind = 'team' AND pa.payee_id = tm.id))
					 ORDER BY t.created_at DESC`,
					payeeId,
					payeeId
				)
			: await all<TransferRow>('SELECT * FROM payout_transfers WHERE payee_kind = ? AND payee_id = ? ORDER BY created_at DESC', kind, payeeId);
	const sum = (s: TransferRow['status']) => rows.filter((r) => r.status === s).reduce((n, r) => n + Number(r.amount_cents) - Number(r.reversed_cents), 0);
	return {
		payeeKind: kind,
		payeeId,
		name,
		provider: paymentProvider(),
		status: statusOf(a),
		payoutsEnabled: !!a?.payouts_enabled,
		canManage: await canManagePayee(user, kind, payeeId),
		viaClub,
		heldCents: sum('held'),
		sentCents: sum('sent'),
		failedCents: sum('failed'),
		recent: await Promise.all(rows.slice(0, 25).map((r) => transferDto(r, { kind, id: payeeId })))
	};
}

// ---------- Refunds ----------

/**
 * We refunded a payment or ticket order: anything not yet sent to the payee is simply never sent.
 * A transfer already sent is reversed when Stripe confirms the refund (chargeRefunded below), or
 * here on a development server where nothing really moved.
 */
export async function takeBackEarning(sourceKind: 'payment' | 'ticket_order', sourceId: string) {
	const t = await get<TransferRow>('SELECT * FROM payout_transfers WHERE source_kind = ? AND source_id = ?', sourceKind, sourceId);
	if (!t) return;
	if (t.status === 'held' || t.status === 'failed' || (t.status === 'sent' && t.stripe_transfer_id?.startsWith('tr_test_')))
		await run("UPDATE payout_transfers SET status = 'reversed', reversed_cents = amount_cents WHERE id = ?", t.id);
}

/** A charge was refunded in Stripe: take back the payee's share of what was refunded. */
export async function chargeRefunded(c: { id: string; amount: number; amount_refunded: number; payment_intent: string | null }) {
	let t = await get<TransferRow>('SELECT * FROM payout_transfers WHERE stripe_charge_id = ?', c.id);
	if (!t && c.payment_intent) {
		const sessions = await stripe<{ data: { id: string }[] }>('GET', `/checkout/sessions?payment_intent=${encodeURIComponent(c.payment_intent)}`);
		const sid = sessions.data[0]?.id;
		if (sid) t = await get<TransferRow>('SELECT * FROM payout_transfers WHERE checkout_id = ?', sid);
	}
	if (!t || !c.amount) return;
	const shouldBe = Math.min(Number(t.amount_cents), Math.round((Number(t.amount_cents) * c.amount_refunded) / c.amount));
	const more = shouldBe - Number(t.reversed_cents);
	if (more <= 0) return;
	if (t.status === 'sent' && t.stripe_transfer_id && !t.stripe_transfer_id.startsWith('tr_test_')) {
		await stripe('POST', `/transfers/${t.stripe_transfer_id}/reversals`, { amount: String(more), 'metadata[charge]': c.id }, { idempotencyKey: `reverse-${t.id}-${shouldBe}` });
	}
	const full = shouldBe >= Number(t.amount_cents);
	await run('UPDATE payout_transfers SET reversed_cents = ?, status = CASE WHEN ? = 1 THEN \'reversed\' ELSE status END, stripe_charge_id = COALESCE(stripe_charge_id, ?) WHERE id = ?', shouldBe, full ? 1 : 0, c.id, t.id);
}

// ---------- Somos Sports staff ----------

/** Everything still owed, by payee, and what's failed: for staff to chase. */
export async function opsPayouts(user: SessionUser) {
	if (!isOps(user)) throw notFound('Not found');
	const rows = await all<{ payee_kind: PayeeKind; payee_id: string; status: string; n: number; cents: number; oldest: string; error: string | null }>(
		`SELECT payee_kind, payee_id, status, COUNT(*)::int n, SUM(amount_cents - reversed_cents)::int cents, MIN(created_at) oldest, MAX(error) error
		 FROM payout_transfers WHERE status IN ('held','failed') GROUP BY payee_kind, payee_id, status ORDER BY MIN(created_at)`
	);
	const totals = await all<{ status: string; cents: number }>('SELECT status, COALESCE(SUM(amount_cents - reversed_cents), 0)::int cents FROM payout_transfers GROUP BY status');
	return {
		provider: paymentProvider(),
		totals: Object.fromEntries(totals.map((t) => [t.status, Number(t.cents)])),
		open: await Promise.all(
			rows.map(async (r) => ({
				payeeKind: r.payee_kind,
				payeeId: r.payee_id,
				name: await payeeName(r.payee_kind, r.payee_id).catch(() => '(deleted)'),
				status: r.status,
				account: statusOf(await accountRow(r.payee_kind, r.payee_id)),
				count: Number(r.n),
				cents: Number(r.cents),
				oldest: r.oldest,
				error: r.error
			}))
		)
	};
}
