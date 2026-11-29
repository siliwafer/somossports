/**
 * Payments: league registration fees, team dues, and shared costs split
 * between families.
 *
 *  - A charge is what's owed (e.g. "Spring dues, $85 a player"); it has one
 *    line per payer: a family, or for a league fee the team.
 *  - Paying opens Stripe Checkout (STRIPE_SECRET_KEY). Stripe calls the
 *    webhook (STRIPE_WEBHOOK_SECRET) and the line is marked paid; the return
 *    page also confirms it, so a missed webhook can't lose a payment.
 *  - Without Stripe keys, development servers use a test checkout that marks
 *    the line paid without charging anyone; production says payments aren't
 *    set up.
 *  - Coaches and organizers can mark a line paid (cash, check) or waive it.
 *  - Coaches and organizers set the price they want to receive. Payers are
 *    charged that price plus our fee (PLATFORM_FEE_PERCENT, 3% by default, with
 *    per-organization and per-team overrides set by Somos Sports) plus card
 *    processing, grossed up so the price arrives in full. Payers only ever see
 *    the total; coaches and organizers only ever see their price. Paid in cash,
 *    a line is just the price.
 *  - Money goes to the Somos Sports Stripe account; what each organization or
 *    team is owed (the price) is sent on to its connected account (payouts.ts).
 */
import { dateLocaleFor, type Locale } from '../i18n/core.ts';
import { tl } from './locale.ts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { all, get, run, now, id, inList, tx } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { canManageSchedule, isGuardian, requireTeamAccess, teamStaffRole } from './policy.ts';
import { orgRoles } from './orgs.ts';
import { notify } from './notify.ts';
import { requireNotFrozen } from './trust.ts';
import type { Charge, ChargeKind, MyPayments, OrgPlayerFee, PaymentLine } from '../types.ts';

const env = (k: string) => process.env[k]?.trim() || '';

export function paymentProvider(): MyPayments['provider'] {
	// Demo data is seeded in test mode (scripts/seed.ts), never charging real cards.
	if (process.env.SOMOSSPORTS_SEEDING === 'yes') return 'test';
	if (env('STRIPE_SECRET_KEY')) return 'stripe';
	return process.env.NODE_ENV === 'production' ? null : 'test';
}

interface LineRow {
	id: string;
	charge_id: string;
	kind: ChargeKind;
	title: string;
	household_id: string | null;
	household_name: string | null;
	payer_team_id: string | null;
	payer_team_name: string | null;
	player_first: string | null;
	amount_cents: number;
	charged_cents: number | null;
	status: 'due' | 'paid' | 'waived' | 'refunded';
	method: string | null;
	paid_at: string | null;
	due_at: string | null;
	due_zone?: string | null;
	from_name: string;
	checkout_id: string | null;
}

const LINE_SELECT = `SELECT p.*, c.kind, c.title, c.due_at, h.name household_name, pt.name payer_team_name, pl.first_name player_first,
	COALESCE(t.name, o.name, '') from_name, COALESCE(t.timezone, pt.timezone) due_zone
	FROM payments p JOIN charges c ON c.id = p.charge_id
	LEFT JOIN households h ON h.id = p.household_id LEFT JOIN teams pt ON pt.id = p.payer_team_id
	LEFT JOIN players pl ON pl.id = p.player_id LEFT JOIN teams t ON t.id = c.team_id LEFT JOIN organizations o ON o.id = c.org_id`;

async function canPayLine(user: SessionUser, l: Pick<LineRow, 'household_id' | 'payer_team_id' | 'status'>) {
	if (l.status !== 'due') return false;
	if (l.household_id) return l.household_id === user.householdId && isGuardian(user);
	if (l.payer_team_id) return !!(await teamStaffRole(user.id, l.payer_team_id));
	return false;
}

// ---------- Fees ----------

const pct = (name: string, fallback: number) => {
	const n = Number(env(name));
	return env(name) && Number.isFinite(n) && n >= 0 ? n : fallback;
};
/** Our fee when nothing overrides it. */
export const defaultFeePercent = () => pct('PLATFORM_FEE_PERCENT', 3);
/** Card processing (Stripe's US card rate). */
const cardPercent = () => pct('STRIPE_FEE_PERCENT', 2.9);
const cardFixedCents = () => pct('STRIPE_FEE_FIXED_CENTS', 30);

/**
 * What to charge so that, after our fee and card processing come out, the
 * price arrives in full: charged − card(charged) − ours = price.
 */
export function grossUp(priceCents: number, feePercent: number) {
	const platform = Math.round((priceCents * feePercent) / 100);
	const charged = Math.ceil((priceCents + platform + cardFixedCents()) / (1 - cardPercent() / 100));
	return { charged, platform, processing: charged - priceCents - platform };
}

/** Our fee for a charge: the team's override, else the organization's, else the default. */
export async function feePercentFor(c: { team_id?: string | null; org_id?: string | null }) {
	if (c.team_id) {
		const t = await get<{ fee_percent: number | null }>('SELECT fee_percent FROM teams WHERE id = ?', c.team_id);
		if (t?.fee_percent != null) return Number(t.fee_percent);
	}
	if (c.org_id) {
		const o = await get<{ fee_percent: number | null }>('SELECT fee_percent FROM organizations WHERE id = ?', c.org_id);
		if (o?.fee_percent != null) return Number(o.fee_percent);
	}
	return defaultFeePercent();
}

/** Insert one line, with what the payer is charged worked out now (so what they see is what they pay). */
async function insertLine(chargeId: string, feePercent: number, line: { householdId?: string | null; payerTeamId?: string | null; playerId?: string | null; amountCents: number }) {
	const g = grossUp(line.amountCents, feePercent);
	await run(
		`INSERT INTO payments (id, charge_id, household_id, payer_team_id, player_id, amount_cents, charged_cents, platform_cents, processing_cents, fee_percent, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id('pay'),
		chargeId,
		line.householdId ?? null,
		line.payerTeamId ?? null,
		line.playerId ?? null,
		line.amountCents,
		g.charged,
		g.platform,
		g.processing,
		feePercent,
		now()
	);
	return g.charged;
}

/** Lines made before fees existed: work out the charge once, with today's rate. */
async function chargedCents(l: Pick<LineRow, 'id' | 'charge_id' | 'amount_cents' | 'charged_cents'>) {
	if (l.charged_cents != null) return Number(l.charged_cents);
	const c = (await get<{ team_id: string | null; org_id: string | null }>('SELECT team_id, org_id FROM charges WHERE id = ?', l.charge_id))!;
	const fp = await feePercentFor(c);
	const g = grossUp(Number(l.amount_cents), fp);
	await run('UPDATE payments SET charged_cents = ?, platform_cents = ?, processing_cents = ?, fee_percent = ? WHERE id = ? AND charged_cents IS NULL', g.charged, g.platform, g.processing, fp, l.id);
	return g.charged;
}

/** Is this person the one who pays this line (their family, or a team they coach for a league fee)? */
async function isPayer(user: SessionUser, l: Pick<LineRow, 'household_id' | 'payer_team_id'>) {
	if (l.household_id) return l.household_id === user.householdId;
	if (l.payer_team_id) return !!(await teamStaffRole(user.id, l.payer_team_id));
	return false;
}

/**
 * The amount this person sees: the payer sees what they're charged (or what
 * they actually paid, if it went in as cash or was waived); everyone else
 * (coaches, organizers) sees the price.
 */
async function amountFor(user: SessionUser, l: LineRow) {
	if (!(await isPayer(user, l))) return Number(l.amount_cents);
	if (l.status !== 'due' && l.method !== 'card' && l.method !== 'test') return Number(l.amount_cents);
	return chargedCents(l);
}

async function toLine(user: SessionUser, l: LineRow): Promise<PaymentLine> {
	return {
		id: l.id,
		chargeId: l.charge_id,
		kind: l.kind,
		title: l.title,
		payer: l.household_name ?? l.payer_team_name ?? '',
		householdId: l.household_id,
		teamId: l.payer_team_id,
		playerName: l.player_first,
		amountCents: await amountFor(user, l),
		status: l.status,
		method: l.method,
		paidAt: l.paid_at,
		dueAt: l.due_at,
		from: l.from_name,
		canPay: await canPayLine(user, l)
	};
}

/** What you (your family, or teams you coach for league fees) owe and have paid. */
export async function myPayments(user: SessionUser): Promise<MyPayments> {
	const teams = (await all<{ team_id: string }>('SELECT team_id FROM team_staff WHERE user_id = ?', user.id)).map((t) => t.team_id);
	const conds = [user.householdId && isGuardian(user) ? 'p.household_id = ?' : null, teams.length ? `p.payer_team_id IN (${inList(teams)})` : null].filter(Boolean);
	if (!conds.length) return { provider: paymentProvider(), due: [], paid: [] };
	const args = [...(user.householdId && isGuardian(user) ? [user.householdId] : []), ...teams];
	const rows = await all<LineRow>(`${LINE_SELECT} WHERE (${conds.join(' OR ')}) ORDER BY COALESCE(c.due_at, p.created_at)`, ...args);
	const lines = await Promise.all(rows.map((r) => toLine(user, r)));
	return { provider: paymentProvider(), due: lines.filter((l) => l.status === 'due'), paid: lines.filter((l) => l.status !== 'due').reverse() };
}

async function chargeDto(user: SessionUser, chargeId: string): Promise<Charge> {
	const c = await get<{ id: string; kind: ChargeKind; title: string; note: string | null; amount_cents: number; due_at: string | null; team_id: string | null; team_name: string | null; org_id: string | null; division_id: string | null; created_at: string }>(
		'SELECT c.*, t.name team_name FROM charges c LEFT JOIN teams t ON t.id = c.team_id WHERE c.id = ?',
		chargeId
	);
	if (!c) throw notFound('Charge not found');
	const rows = await all<LineRow>(`${LINE_SELECT} WHERE p.charge_id = ? ORDER BY COALESCE(h.name, pt.name), pl.first_name`, chargeId);
	const lines = await Promise.all(rows.map((r) => toLine(user, r)));
	const manage = await canManageCharge(user, c);
	// Coaches and organizers see the price they set; families see what they'd be charged.
	const shown = manage ? Number(c.amount_cents) : (lines.find((l) => l.householdId === user.householdId)?.amountCents ?? grossUp(Number(c.amount_cents), await feePercentFor(c)).charged);
	const base = (status: string) => rows.filter((r) => (status === 'due' ? r.status === 'due' : r.status === 'paid')).reduce((n, r) => n + Number(r.amount_cents), 0);
	return {
		id: c.id,
		kind: c.kind,
		title: c.title,
		note: c.note,
		amountCents: shown,
		dueAt: c.due_at,
		teamId: c.team_id,
		teamName: c.team_name,
		orgId: c.org_id,
		divisionId: c.division_id,
		createdAt: c.created_at,
		// What the team or organization collects: always the price.
		totals: {
			dueCents: base('due'),
			paidCents: base('paid'),
			lines: lines.length,
			paidLines: lines.filter((l) => l.status !== 'due').length
		},
		lines,
		canManage: manage
	};
}

async function canManageCharge(user: SessionUser, c: { team_id: string | null; org_id: string | null }) {
	if (c.team_id && (await canManageSchedule(user, c.team_id))) return true;
	if (c.org_id) return (await orgRoles(user.id, c.org_id)).includes('admin');
	return false;
}

/** A team's dues and split costs, for its staff (everything) or families (their own lines). */
export async function teamCharges(user: SessionUser, teamId: string): Promise<Charge[]> {
	await requireTeamAccess(user, teamId);
	const ids = await all<{ id: string }>('SELECT id FROM charges WHERE team_id = ? ORDER BY created_at DESC', teamId);
	const out = await Promise.all(ids.map((c) => chargeDto(user, c.id)));
	if (await canManageSchedule(user, teamId)) return out;
	return out.map((c) => ({ ...c, lines: c.lines.filter((l) => l.householdId === user.householdId) }));
}

const cents = (v: unknown) => {
	const n = Math.round(Number(v));
	return Number.isFinite(n) && n >= 50 && n <= 10_000_000 ? n : null;
};

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Dues: the amount per player, one line per rostered player's family.
 * Expense: a total split evenly between the families on the roster (the
 * first families cover any odd cents).
 */
export async function createTeamCharge(user: SessionUser, teamId: string, input: { kind?: unknown; title?: unknown; note?: unknown; amountCents?: unknown; dueAt?: unknown; playerIds?: string[] }) {
	if (!(await canManageSchedule(user, teamId))) throw forbidden('Only coaches and managers can request payments');
	const kind = input.kind === 'expense' ? 'expense' : 'dues';
	const title = clean(input.title, 100);
	if (!title) throw badRequest('Give it a name, like “Spring dues”');
	const amount = cents(input.amountCents);
	if (!amount) throw badRequest('Amount must be at least $0.50');
	const due = typeof input.dueAt === 'string' && !Number.isNaN(Date.parse(input.dueAt)) ? new Date(input.dueAt).toISOString() : null;
	const roster = (await all<{ player_id: string; household_id: string; first_name: string }>(
		'SELECT p.id player_id, p.household_id, p.first_name FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? ORDER BY p.household_id, p.first_name',
		teamId
	)).filter((r) => !input.playerIds || input.playerIds.includes(r.player_id));
	if (!roster.length) throw badRequest('Add players to the roster first');
	const chargeId = id('chg');
	await tx(async () => {
		await run(
			'INSERT INTO charges (id, kind, team_id, title, note, amount_cents, due_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
			chargeId,
			kind,
			teamId,
			title,
			clean(input.note, 400) || null,
			amount,
			due,
			user.id,
			now()
		);
		const fp = await feePercentFor({ team_id: teamId });
		if (kind === 'dues') {
			for (const r of roster) await insertLine(chargeId, fp, { householdId: r.household_id, playerId: r.player_id, amountCents: amount });
		} else {
			const families = [...new Set(roster.map((r) => r.household_id))];
			const share = Math.floor(amount / families.length);
			let extra = amount - share * families.length;
			for (const h of families) {
				await insertLine(chargeId, fp, { householdId: h, amountCents: share + (extra > 0 ? 1 : 0) });
				extra--;
			}
		}
	});
	const team = (await get<{ name: string; timezone: string }>('SELECT name, timezone FROM teams WHERE id = ?', teamId))!;
	// Each family hears what they'll be charged.
	const owed = await all<{ household_id: string; total: number }>('SELECT household_id, SUM(charged_cents)::int total FROM payments WHERE charge_id = ? GROUP BY household_id', chargeId);
	for (const o of owed) {
		const guardians = (await all<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL', o.household_id)).map((r) => r.id);
		await notify(guardians, { kind: 'payment', title: tl('{0}: {1}', [team.name, title]), body: due ? tl('{0}, due {1}.', [money(Number(o.total)), dayIn(due, team.timezone)]) : tl('{0}.', [money(Number(o.total))]) }, { except: user.id });
	}
	return chargeDto(user, chargeId);
}

export const money = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** A date in each recipient's language, for notifications. */
/** A due date as the team reads it: in its own time zone, not the server's. */
const dayIn = (iso: string, timeZone?: string | null) => (l: Locale) => new Date(iso).toLocaleDateString(dateLocaleFor(l), { month: 'short', day: 'numeric', timeZone: timeZone || 'America/Los_Angeles' });

/** League fee: when the organizer accepts a team into a division that has a fee, the team owes it. */
export async function chargeRegistration(divisionId: string, teamId: string) {
	const d = await get<{ fee_cents: number | null; name: string; league_name: string; org_id: string }>(
		'SELECT d.fee_cents, d.name, l.name league_name, l.org_id FROM divisions d JOIN leagues l ON l.id = d.league_id WHERE d.id = ?',
		divisionId
	);
	if (!d?.fee_cents) return;
	let charge = await get<{ id: string }>("SELECT id FROM charges WHERE division_id = ? AND kind = 'registration'", divisionId);
	if (!charge) {
		charge = { id: id('chg') };
		await run(
			"INSERT INTO charges (id, kind, org_id, division_id, title, amount_cents, created_at) VALUES (?, 'registration', ?, ?, ?, ?, ?)",
			charge.id,
			d.org_id,
			divisionId,
			`${d.league_name} · ${d.name} registration`,
			d.fee_cents,
			now()
		);
	}
	if (await get('SELECT 1 FROM payments WHERE charge_id = ? AND payer_team_id = ?', charge.id, teamId)) return;
	const charged = await insertLine(charge.id, await feePercentFor({ org_id: d.org_id }), { payerTeamId: teamId, amountCents: d.fee_cents });
	const staff = (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', teamId)).map((s) => s.user_id);
	await notify(staff, { kind: 'payment', title: tl("{0}: registration fee", [d.league_name]), body: tl("{0} for {1}. Pay it from Me → Payments.", [money(charged), d.name]) });
}

/**
 * A team left the division (withdrew or was declined): nothing was paid on an unpaid fee, so it
 * goes away. A paid one stays as a record; returns how many, so the league can refund them.
 */
export async function dropRegistration(divisionId: string, teamId: string): Promise<number> {
	const charge = await get<{ id: string }>("SELECT id FROM charges WHERE division_id = ? AND kind = 'registration'", divisionId);
	if (!charge) return 0;
	await run("DELETE FROM payments WHERE charge_id = ? AND payer_team_id = ? AND status = 'due'", charge.id, teamId);
	return Number((await get<{ n: number }>("SELECT COUNT(*)::int n FROM payments WHERE charge_id = ? AND payer_team_id = ? AND status = 'paid'", charge.id, teamId))!.n);
}

/** Registration fees for a division (organizer view). */
export async function divisionCharges(user: SessionUser, divisionId: string): Promise<Charge[]> {
	const ids = await all<{ id: string; org_id: string }>('SELECT id, org_id FROM charges WHERE division_id = ?', divisionId);
	const out: Charge[] = [];
	for (const c of ids) if ((await orgRoles(user.id, c.org_id)).length) out.push(await chargeDto(user, c.id));
	return out;
}

export async function getCharge(user: SessionUser, chargeId: string) {
	const c = await chargeDto(user, chargeId);
	if (c.canManage) return c;
	// A family sees its own lines, never who else has or hasn't paid.
	const mine = c.lines.filter((l) => l.canPay || (!!user.householdId && l.householdId === user.householdId));
	if (!mine.length) throw notFound('Charge not found');
	return { ...c, lines: mine, totals: { dueCents: 0, paidCents: 0, lines: mine.length, paidLines: mine.filter((l) => l.status === 'paid').length } };
}

async function lineRow(lineId: string) {
	const l = await get<LineRow>(`${LINE_SELECT} WHERE p.id = ?`, lineId);
	if (!l) throw notFound('Payment not found');
	return l;
}

/** Coaches and organizers record cash or a check, waive a line, or reopen it. */
export async function markLine(user: SessionUser, lineId: string, status: unknown) {
	const l = await lineRow(lineId);
	const c = (await get<{ team_id: string | null; org_id: string | null }>('SELECT team_id, org_id FROM charges WHERE id = ?', l.charge_id))!;
	if (!(await canManageCharge(user, c))) throw forbidden();
	// A card payment is real money: it can only be undone with a refund, never overwritten.
	if (l.status === 'paid' && (l.method === 'card' || l.method === 'test')) throw badRequest('This was paid by card. Refund it instead.');
	if (l.status === 'refunded') throw badRequest('This was refunded');
	if (status === 'paid') await run("UPDATE payments SET status = 'paid', method = 'cash', paid_at = ?, paid_by = ? WHERE id = ?", now(), user.id, lineId);
	else if (status === 'waived') await run("UPDATE payments SET status = 'waived', method = 'waived', paid_at = ?, paid_by = ? WHERE id = ?", now(), user.id, lineId);
	else if (status === 'due') await run("UPDATE payments SET status = 'due', method = NULL, paid_at = NULL, paid_by = NULL WHERE id = ?", lineId);
	else throw badRequest('status must be paid, waived or due');
	return chargeDto(user, l.charge_id);
}

export async function deleteCharge(user: SessionUser, chargeId: string) {
	const c = await get<{ team_id: string | null; org_id: string | null }>('SELECT team_id, org_id FROM charges WHERE id = ?', chargeId);
	if (!c) throw notFound('Charge not found');
	if (!(await canManageCharge(user, c))) throw forbidden();
	if (await get("SELECT 1 FROM payments WHERE charge_id = ? AND status = 'paid' AND method IN ('card','test')", chargeId))
		throw badRequest('Someone has already paid by card. Refund them in Stripe first.');
	await run('DELETE FROM charges WHERE id = ?', chargeId);
}

// ---------- Checkout ----------

export async function stripe<T>(method: string, path: string, form?: Record<string, string>, opts: { idempotencyKey?: string } = {}): Promise<T> {
	const headers: Record<string, string> = { authorization: `Bearer ${env('STRIPE_SECRET_KEY')}`, 'content-type': 'application/x-www-form-urlencoded' };
	if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
	const res = await fetch(`https://api.stripe.com/v1${path}`, {
		method,
		headers,
		body: form ? new URLSearchParams(form).toString() : undefined
	});
	const json = (await res.json().catch(() => ({}))) as T & { error?: { message: string } };
	if (!res.ok) throw new Error(`Stripe ${method} ${path}: ${json.error?.message ?? res.status}`);
	return json;
}

/** Start paying a line. Returns where to send the payer. */
export async function startCheckout(user: SessionUser, lineId: string, base: string): Promise<{ url: string }> {
	const l = await lineRow(lineId);
	if (!(await canPayLine(user, l))) throw forbidden(l.status === 'due' ? 'You can’t pay this one' : 'This is already paid');
	await requireNotFrozen((await get<{ team_id: string | null; org_id: string | null }>('SELECT team_id, org_id FROM charges WHERE id = ?', l.charge_id))!);
	const provider = paymentProvider();
	if (!provider) throw badRequest('Payments aren’t set up on this server yet');
	if (provider === 'test') {
		await markPaid(lineId, 'test', null, user.id);
		return { url: `${base}/payments?paid=${lineId}` };
	}
	// A second tap (or another guardian) reuses the checkout already open, so one line is never paid twice.
	if (l.checkout_id) {
		const open = await stripe<{ status: string; payment_status: string; url: string | null }>('GET', `/checkout/sessions/${l.checkout_id}`).catch(() => null);
		if (open?.status === 'open' && open.url) return { url: open.url };
		if (open?.payment_status === 'paid') {
			await markPaid(lineId, 'card', l.checkout_id, null);
			throw badRequest('This is already paid');
		}
	}
	const session = await stripe<{ id: string; url: string }>('POST', '/checkout/sessions', {
		mode: 'payment',
		'line_items[0][price_data][currency]': 'usd',
		'line_items[0][price_data][product_data][name]': `${l.title}${l.player_first ? ` · ${l.player_first}` : ''}`,
		'line_items[0][price_data][product_data][description]': l.from_name,
		'line_items[0][price_data][unit_amount]': String(await chargedCents(l)),
		'line_items[0][quantity]': '1',
		client_reference_id: lineId,
		'metadata[payment_id]': lineId,
		success_url: `${base}/payments?session={CHECKOUT_SESSION_ID}`,
		cancel_url: `${base}/payments?cancelled=1`
	});
	await run('UPDATE payments SET checkout_id = ? WHERE id = ?', session.id, lineId);
	return { url: session.url };
}

async function markPaid(lineId: string, method: string, checkoutId: string | null, byUserId: string | null) {
	const res = await run(
		"UPDATE payments SET status = 'paid', method = ?, paid_at = ?, paid_by = ?, checkout_id = COALESCE(?, checkout_id) WHERE id = ? AND status = 'due'",
		method,
		now(),
		byUserId,
		checkoutId,
		lineId
	);
	if (!res.changes) {
		// A second card payment for a line that's already settled (a second checkout, or the coach
		// marked it paid in cash meanwhile): give the money straight back rather than keep it.
		const cur = await get<{ status: string; method: string | null; checkout_id: string | null }>('SELECT status, method, checkout_id FROM payments WHERE id = ?', lineId);
		if (method === 'card' && checkoutId && cur && (cur.method !== 'card' || cur.checkout_id !== checkoutId)) {
			await refundCheckout(checkoutId, `duplicate-${checkoutId}`).catch((err) => console.error('[payments] duplicate refund failed', checkoutId, err));
			console.warn('[payments] refunded a duplicate payment for', lineId, checkoutId);
		}
		return;
	}
	// What the team or organization is owed, sent on to them (payouts.ts).
	if (method === 'card' || method === 'test') await (await import('./payouts.ts')).recordPaymentEarning(lineId).catch((err) => console.error('[payouts] record', lineId, err));
	// Let whoever asked for the money know.
	const c = (await get<{ created_by: string | null; title: string; team_id: string | null; org_id: string | null }>(
		'SELECT c.created_by, c.title, c.team_id, c.org_id FROM payments p JOIN charges c ON c.id = p.charge_id WHERE p.id = ?',
		lineId
	))!;
	const l = await lineRow(lineId);
	const to = c.created_by ? [c.created_by] : c.org_id ? (await all<{ user_id: string }>("SELECT user_id FROM org_roles WHERE org_id = ? AND role = 'admin'", c.org_id)).map((r) => r.user_id) : [];
	await notify(to, { kind: 'payment', title: tl("Paid: {0}", [c.title]), body: tl("{0} paid {1}.", [l.household_name ?? l.payer_team_name ?? tl('Someone'), money(Number(l.amount_cents))]) });
}

/** Give back a whole card payment made through a Checkout Session. */
export async function refundCheckout(checkoutId: string, key: string) {
	if (paymentProvider() !== 'stripe' || !checkoutId.startsWith('cs_')) return;
	const s = await stripe<{ payment_intent: string | null }>('GET', `/checkout/sessions/${checkoutId}`);
	if (!s.payment_intent) throw new Error('No payment to refund');
	await stripe('POST', '/refunds', { payment_intent: s.payment_intent, reason: 'requested_by_customer' }, { idempotencyKey: `refund-${key}` });
}

/**
 * The team or organization that asked for a card payment gives it back: the money goes back to
 * the card, the payee's share is taken back, and the line shows as refunded.
 */
export async function refundLine(user: SessionUser, lineId: string) {
	const l = await lineRow(lineId);
	const c = (await get<{ team_id: string | null; org_id: string | null }>('SELECT team_id, org_id FROM charges WHERE id = ?', l.charge_id))!;
	if (!(await canManageCharge(user, c))) throw forbidden();
	await refundLineNow(lineId);
	return chargeDto(user, l.charge_id);
}

/** The refund itself, for whoever may give it (the payee above, or Somos Sports staff). */
export async function refundLineNow(lineId: string) {
	const l = await lineRow(lineId);
	if (l.status === 'refunded') return;
	if (l.status !== 'paid' || (l.method !== 'card' && l.method !== 'test')) throw badRequest('Only card payments can be refunded. Mark it due again instead.');
	if (l.method === 'card') {
		if (!l.checkout_id) throw badRequest('This payment can’t be found in Stripe');
		await refundCheckout(l.checkout_id, `line-${lineId}`);
	}
	await markLineRefunded(lineId);
	const to = l.household_id ? (await all<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL', l.household_id)).map((r) => r.id) : [];
	await notify(to, { kind: 'payment', title: tl('Refunded: {0}', [l.title]), body: tl('{0} is on its way back to your card.', [money(Number(l.charged_cents ?? l.amount_cents))]), path: '/payments' });
}

/** Refunded (by us, or in Stripe): the line says so, and the payee's share comes back. */
export async function markLineRefunded(lineId: string) {
	const res = await run("UPDATE payments SET status = 'refunded' WHERE id = ? AND status = 'paid'", lineId);
	if (res.changes) await (await import('./payouts.ts')).takeBackEarning('payment', lineId);
}

/** The payer came back from Stripe: confirm with Stripe directly (in case the webhook is late). */
export async function confirmCheckout(sessionId: string) {
	if (paymentProvider() !== 'stripe' || !/^cs_[\w]+$/.test(sessionId)) return null;
	const s = await stripe<{ payment_status: string; client_reference_id: string | null }>('GET', `/checkout/sessions/${sessionId}`);
	if (s.payment_status === 'paid' && s.client_reference_id) await markPaid(s.client_reference_id, 'card', sessionId, null);
	return s.payment_status;
}

/**
 * Stripe webhook, verified with the Stripe-Signature header. Our account's events are signed with
 * STRIPE_WEBHOOK_SECRET; connected accounts' (account.updated) come from a second endpoint in the
 * Stripe dashboard, signed with STRIPE_CONNECT_WEBHOOK_SECRET.
 *  - checkout.session.completed marks the line or ticket order paid
 *  - checkout.session.expired puts held seats back on sale
 *  - account.updated keeps a payee's payout account current (payouts.ts)
 *  - charge.refunded takes the payee's share back (payouts.ts)
 *  - charge.dispute.* records chargebacks for staff (disputes.ts)
 */
export async function stripeWebhook(raw: string, signature: string | null) {
	const secrets = [env('STRIPE_WEBHOOK_SECRET'), env('STRIPE_CONNECT_WEBHOOK_SECRET')].filter(Boolean);
	if (!secrets.length || !signature) throw forbidden('Webhook not configured');
	const parts = Object.fromEntries(signature.split(',').map((kv) => kv.split('=') as [string, string]));
	const signatures = signature.split(',').filter((kv) => kv.startsWith('v1=')).map((kv) => Buffer.from(kv.slice(3), 'hex'));
	const fresh = Math.abs(Date.now() / 1000 - Number(parts.t)) <= 600;
	const valid = secrets.some((secret) => {
		const expected = Buffer.from(createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest('hex'), 'hex');
		return signatures.some((given) => given.length === 32 && timingSafeEqual(given, expected));
	});
	if (!valid || !fresh) throw forbidden('Bad signature');
	const event = JSON.parse(raw) as { type: string; data: { object: Record<string, any> & { id: string; client_reference_id?: string; payment_status?: string } } };
	const o = event.data.object;
	if (event.type === 'account.updated') return (await import('./payouts.ts')).applyStripeAccount(o as any);
	// Chargebacks: opened, updated (evidence, status) and closed (won or lost).
	if (event.type.startsWith('charge.dispute.')) return (await import('./disputes.ts')).applyDispute(o as any);
	if (event.type === 'charge.refunded') {
		await (await import('./payouts.ts')).chargeRefunded(o as any);
		// Refunded in full (here or from the Stripe dashboard): the line or the tickets are void.
		if (o.amount_refunded >= o.amount && o.payment_intent) {
			const sessions = await stripe<{ data: { id: string; client_reference_id: string | null }[] }>('GET', `/checkout/sessions?payment_intent=${encodeURIComponent(o.payment_intent)}`);
			const ref = sessions.data[0]?.client_reference_id;
			if (ref?.startsWith('tko_')) await (await import('./tickets.ts')).markOrderRefunded(ref);
			else if (ref) await markLineRefunded(ref);
		}
		return;
	}
	if (event.type === 'checkout.session.completed' && o.payment_status === 'paid' && o.client_reference_id) {
		// Ticket orders (tko_…) are paid the same way; tickets.ts issues them.
		if (o.client_reference_id.startsWith('tko_')) await (await import('./tickets.ts')).markOrderPaid(o.client_reference_id, 'card', o.id);
		else await markPaid(o.client_reference_id, 'card', o.id, null);
	} else if ((event.type === 'checkout.session.expired') && o.client_reference_id?.startsWith('tko_')) {
		await (await import('./tickets.ts')).releaseOrder(o.client_reference_id);
	}
}

/** Daily: remind families about what's due in the next 3 days or overdue (at most every 3 days per line). */
export async function sendPaymentReminders() {
	const soon = new Date(Date.now() + 3 * 86400_000).toISOString();
	const since = new Date(Date.now() - 3 * 86400_000).toISOString();
	const rows = await all<LineRow>(
		`${LINE_SELECT} WHERE p.status = 'due' AND c.due_at IS NOT NULL AND c.due_at <= ? AND (p.reminded_at IS NULL OR p.reminded_at < ?)`,
		soon,
		since
	);
	for (const l of rows) {
		const to = l.household_id
			? (await all<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL', l.household_id)).map((r) => r.id)
			: (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', l.payer_team_id)).map((r) => r.user_id);
		const overdue = Date.parse(l.due_at!) < Date.now();
		await notify(to, { kind: 'payment', title: overdue ? tl('Overdue: {0}', [l.title]) : tl('Due soon: {0}', [l.title]), body: tl("{0} to {1}{2}, due {3}.", [money(await chargedCents(l)), l.from_name, l.player_first ? tl(' for {0}', [l.player_first]) : '', dayIn(l.due_at!, l.due_zone)]) });
		await run('UPDATE payments SET reminded_at = ? WHERE id = ?', now(), l.id);
	}
}

/** Set the division's registration fee (organizer). */
export async function setDivisionFee(user: SessionUser, divisionId: string, feeCents: unknown) {
	const d = await get<{ org_id: string }>('SELECT l.org_id FROM divisions d JOIN leagues l ON l.id = d.league_id WHERE d.id = ?', divisionId);
	if (!d) throw notFound('Division not found');
	if (!(await orgRoles(user.id, d.org_id)).includes('admin')) throw forbidden('Only organization admins set fees');
	const fee = feeCents === null || feeCents === 0 || feeCents === '' ? null : cents(feeCents);
	if (feeCents !== null && feeCents !== 0 && feeCents !== '' && !fee) throw badRequest('Fee must be at least $0.50');
	await run('UPDATE divisions SET fee_cents = ? WHERE id = ?', fee, divisionId);
}

/** Outstanding league (team) fees for an organization. */
export async function orgUnpaid(orgId: string) {
	const r = await get<{ n: number; c: number }>(
		"SELECT COUNT(*)::int n, COALESCE(SUM(p.amount_cents), 0)::int c FROM payments p JOIN charges c ON c.id = p.charge_id WHERE c.org_id = ? AND c.division_id IS NOT NULL AND p.status = 'due'",
		orgId
	);
	return { count: Number(r?.n ?? 0), cents: Number(r?.c ?? 0) };
}

// ---------- Organization player registration ----------
//
// An organization can ask every player in its leagues for a registration fee
// (its insurance, membership, whatever it covers). Paid once, it covers the
// player on any team in the organization's leagues until a date the
// organization sets. Joining a second team there doesn't charge again; when
// the date passes, players still playing owe it again for the next period.

const ORG_REG = "c.kind = 'registration' AND c.division_id IS NULL";

/** Players on teams in this organization's leagues whose season isn't over (no games yet, or games still to come). */
async function orgPlayers(orgId: string) {
	return all<{ player_id: string; household_id: string; first_name: string }>(
		`SELECT DISTINCT p.id player_id, p.household_id, p.first_name FROM roster r
		 JOIN players p ON p.id = r.player_id
		 JOIN division_teams dt ON dt.team_id = r.team_id AND dt.status = 'accepted'
		 JOIN divisions d ON d.id = dt.division_id JOIN leagues l ON l.id = d.league_id
		 WHERE l.org_id = ?
		   -- Imported players waiting for their family to sign up have nobody to pay yet.
		   AND EXISTS (SELECT 1 FROM users u WHERE u.household_id = p.household_id AND u.player_id IS NULL)
		   AND (NOT EXISTS (SELECT 1 FROM matches m WHERE m.division_id = d.id)
		   OR EXISTS (SELECT 1 FROM matches m WHERE m.division_id = d.id AND m.ends_at > ?))`,
		orgId,
		new Date().toISOString()
	);
}

/** The charge that this period's lines go on, made on first use. */
async function orgRegistrationCharge(o: { id: string; name: string; player_fee_cents: number; player_fee_until: string }) {
	const c = await get<{ id: string; amount_cents: number }>(`SELECT c.id, c.amount_cents FROM charges c WHERE c.org_id = ? AND ${ORG_REG} AND c.covers_until = ?`, o.id, o.player_fee_until);
	if (c) {
		// A new price applies to players asked from now on; lines already made keep theirs.
		if (Number(c.amount_cents) !== Number(o.player_fee_cents)) await run('UPDATE charges SET amount_cents = ? WHERE id = ?', o.player_fee_cents, c.id);
		return c.id;
	}
	const chargeId = id('chg');
	await run(
		"INSERT INTO charges (id, kind, org_id, title, amount_cents, covers_until, created_at) VALUES (?, 'registration', ?, ?, ?, ?, ?)",
		chargeId,
		o.id,
		`${o.name} player registration`,
		o.player_fee_cents,
		o.player_fee_until,
		now()
	);
	return chargeId;
}

/**
 * Ask each player in the organization's leagues who isn't covered right now
 * (no registration of theirs, paid, waived or still due, runs past today).
 */
export async function syncOrgPlayerFees(orgId: string) {
	const o = await get<{ id: string; name: string; player_fee_cents: number | null; player_fee_until: string | null }>(
		'SELECT id, name, player_fee_cents, player_fee_until FROM organizations WHERE id = ?',
		orgId
	);
	if (!o?.player_fee_cents || !o.player_fee_until || Date.parse(o.player_fee_until) <= Date.now()) return;
	const players = await orgPlayers(orgId);
	if (!players.length) return;
	const covered = new Set(
		(await all<{ player_id: string }>(
			`SELECT DISTINCT p.player_id FROM payments p JOIN charges c ON c.id = p.charge_id WHERE c.org_id = ? AND ${ORG_REG} AND c.covers_until > ? AND p.player_id IS NOT NULL`,
			orgId,
			new Date().toISOString()
		)).map((r) => r.player_id)
	);
	const owe = players.filter((p) => !covered.has(p.player_id));
	if (!owe.length) return;
	const chargeId = await orgRegistrationCharge({ ...o, player_fee_cents: Number(o.player_fee_cents), player_fee_until: o.player_fee_until });
	const fp = await feePercentFor({ org_id: orgId });
	const until = o.player_fee_until;
	for (const p of owe) {
		// Two syncs at once (a roster change while the fee is saved) mustn't ask twice.
		if (await get('SELECT 1 FROM payments WHERE charge_id = ? AND player_id = ?', chargeId, p.player_id)) continue;
		const charged = await insertLine(chargeId, fp, { householdId: p.household_id, playerId: p.player_id, amountCents: Number(o.player_fee_cents) });
		const guardians = (await all<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL', p.household_id)).map((r) => r.id);
		await notify(guardians, {
			kind: 'payment',
			title: tl('{0}: player registration', [o.name]),
			body: tl('{0} for {1}. It covers any team in {2} through {3}. Pay it from Me → Payments.', [money(charged), p.first_name, o.name, dayIn(until)])
		});
	}
}

/** A player joined a team: the organizations whose leagues it plays in may want their registration. */
export async function syncTeamPlayerFees(teamId: string) {
	const orgs = await all<{ org_id: string }>(
		`SELECT DISTINCT l.org_id FROM division_teams dt JOIN divisions d ON d.id = dt.division_id JOIN leagues l ON l.id = d.league_id
		 JOIN organizations o ON o.id = l.org_id WHERE dt.team_id = ? AND dt.status = 'accepted' AND o.player_fee_cents IS NOT NULL`,
		teamId
	);
	for (const o of orgs) await syncOrgPlayerFees(o.org_id);
}

/** Hourly: new players, and registrations that have lapsed. */
export async function syncAllOrgPlayerFees() {
	const orgs = await all<{ id: string }>('SELECT id FROM organizations WHERE player_fee_cents IS NOT NULL AND player_fee_until > ?', new Date().toISOString());
	for (const o of orgs) await syncOrgPlayerFees(o.id);
}

/** The organization's player fee and, for its admins, who has paid this period. */
export async function orgPlayerFee(user: SessionUser, orgId: string): Promise<OrgPlayerFee> {
	const o = await get<{ player_fee_cents: number | null; player_fee_until: string | null }>('SELECT player_fee_cents, player_fee_until FROM organizations WHERE id = ?', orgId);
	if (!o) throw notFound('Organization not found');
	const admin = (await orgRoles(user.id, orgId)).includes('admin');
	const current = admin && o.player_fee_until
		? await get<{ id: string }>(`SELECT c.id FROM charges c WHERE c.org_id = ? AND ${ORG_REG} AND c.covers_until = ?`, orgId, o.player_fee_until)
		: undefined;
	return {
		feeCents: o.player_fee_cents == null ? null : Number(o.player_fee_cents),
		until: o.player_fee_until,
		charge: current ? await chargeDto(user, current.id) : null
	};
}

/** Admins set (or clear, with feeCents null) the per-player fee and the date it's good through. */
export async function setOrgPlayerFee(user: SessionUser, orgId: string, input: { feeCents?: unknown; until?: unknown }) {
	if (!(await orgRoles(user.id, orgId)).includes('admin')) throw forbidden('Only organization admins set fees');
	if (input.feeCents === null || input.feeCents === 0 || input.feeCents === '') {
		await run('UPDATE organizations SET player_fee_cents = NULL WHERE id = ?', orgId);
		return orgPlayerFee(user, orgId);
	}
	const fee = cents(input.feeCents);
	if (!fee) throw badRequest('Fee must be at least $0.50');
	const until = typeof input.until === 'string' && !Number.isNaN(Date.parse(input.until)) ? new Date(input.until) : null;
	if (!until) throw badRequest('Choose the date the registration is good through');
	// Good through the whole of that day.
	until.setUTCHours(23, 59, 59, 0);
	if (until.getTime() <= Date.now()) throw badRequest('The good-through date has to be in the future');
	await run('UPDATE organizations SET player_fee_cents = ?, player_fee_until = ? WHERE id = ?', fee, until.toISOString(), orgId);
	await syncOrgPlayerFees(orgId);
	return orgPlayerFee(user, orgId);
}
