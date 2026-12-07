/**
 * Ticket sales: an organization sells tickets for games and events at its venues.
 *
 *  - A ticketed event belongs to a venue and can stand for a league game. Price
 *    tiers are assigned to sections, with optional per-seat overrides (a
 *    different price, or not on sale).
 *  - Anyone can buy on the public page /t/{code}: signed in or as a guest (name
 *    and email). Reserved seats are held while the buyer pays; a partial unique
 *    index on ticket_items means two buyers can never get the same seat, and
 *    general admission is counted against capacity under a row lock.
 *  - Prices are what the organization receives. Buyers pay that plus our fee and
 *    card processing, grossed up per ticket (payments.ts grossUp); buyers see
 *    totals only, staff only ever see their prices.
 *  - Paying uses Stripe Checkout (the session expires with the hold), or the test
 *    provider in development. Free orders are confirmed straight away.
 *  - Organization staff (any role) can see sales; admins and ticketing staff run them.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { all, get, run, now, id, tx, inList, secretToken } from './db.ts';
import type { SessionUser } from './auth.ts';
import { validEmail } from './auth.ts';
import { ApiError, badRequest, forbidden, notFound } from './errors.ts';
import { orgRoles } from './orgs.ts';
import { canScan, canTicket, imageUrl, venueDetail } from './venues.ts';
import { feePercentFor, grossUp, paymentProvider, refundCheckout, stripe } from './payments.ts';
import { sendEmail } from './email.ts';
import { notify } from './notify.ts';
import { t, tl, requestLocale } from './locale.ts';
import { issueTickets, orderKey, qrPayload, checkOrderKey } from './ticketcodes.ts';
import { googleWalletUrl, type PassTicket } from './wallets.ts';
import { sendTicketsEmail, ticketLinks, orderTickets, publicBase, eventTimeZone } from './ticketmail.ts';
import { limit } from './ratelimit.ts';
import { requireNotFrozen } from './trust.ts';
import { supplyRequestsFor } from './supplies.ts';
import type { TicketKind, OrgRole, PlacedOrder, PublicTicketEvent, PublicTicketSection, TicketEventDetail, TicketEventStatus, TicketEventSummary, TicketOrder, TicketOrderSummary, TicketTier } from '../types.ts';

const clean = (s: unknown, max = 100) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
/**
 * How long seats are held while the buyer pays. Stripe's shortest checkout lifetime is 30 minutes
 * from when the session is made, so checkout ends at 31 and the hold outlasts it.
 */
export const HOLD_MINUTES = 33;
const CHECKOUT_MINUTES = 31;
const STATUSES: TicketEventStatus[] = ['draft', 'on_sale', 'closed', 'cancelled'];
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

interface EventRow {
	id: string;
	org_id: string;
	venue_id: string;
	match_id: string | null;
	code: string;
	title: string;
	description: string | null;
	starts_at: string;
	doors_at: string | null;
	status: TicketEventStatus;
	max_per_order: number;
	admission_capacity: number | null;
	org_name: string;
	venue_name: string;
	venue_address: string | null;
}

async function eventRow(where: 'id' | 'code', value: string) {
	const e = await get<EventRow>(
		`SELECT e.*, o.name org_name, v.name venue_name, v.address venue_address
		 FROM ticket_events e JOIN organizations o ON o.id = e.org_id JOIN venues v ON v.id = e.venue_id WHERE e.${where} = ?`,
		value
	);
	if (!e) throw notFound('Event not found');
	return e;
}

async function staff(user: SessionUser, orgId: string, manage: boolean) {
	const roles: OrgRole[] = await orgRoles(user.id, orgId);
	if (manage ? !canTicket(roles) : !roles.length) throw forbidden(manage ? 'Only admins and ticketing staff can run ticket sales' : 'Only organization staff can see ticket sales');
	return roles;
}

function when(v: unknown, what: string) {
	if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) throw badRequest(`${what} must be a date and time`);
	return new Date(v).toISOString();
}

/** Free tickets stay free: no fee on nothing. */
const charged = (price: number, feePercent: number) => (price > 0 ? grossUp(price, feePercent) : { charged: 0, platform: 0, processing: 0 });

/** Holds that ran out: their seats go back on sale. */
async function releaseExpired(eventId?: string) {
	const ts = now();
	const scope = eventId ? ' AND ticket_event_id = ?' : '';
	const args = eventId ? [ts, eventId] : [ts];
	await run(
		`UPDATE ticket_items SET status = 'released' WHERE status = 'held' AND order_id IN (SELECT id FROM ticket_orders WHERE status = 'pending' AND hold_until < ?${scope})`,
		...args
	);
	await run(`UPDATE ticket_orders SET status = 'expired' WHERE status = 'pending' AND hold_until < ?${scope}`, ...args);
}

// ---------- Pricing lookups ----------

interface TierRow {
	id: string;
	name: string;
	price_cents: number;
	color: string;
	kind: TicketKind;
	capacity: number | null;
	description: string | null;
}

async function pricing(eventId: string) {
	const tiers = await all<TierRow>('SELECT id, name, price_cents, color, kind, capacity, description FROM ticket_tiers WHERE ticket_event_id = ? ORDER BY sort, name', eventId);
	const sectionTiers = Object.fromEntries((await all<{ section_id: string; tier_id: string }>('SELECT section_id, tier_id FROM ticket_section_tiers WHERE ticket_event_id = ?', eventId)).map((r) => [r.section_id, r.tier_id]));
	const seatTiers = Object.fromEntries((await all<{ seat_id: string; tier_id: string | null }>('SELECT seat_id, tier_id FROM ticket_seat_tiers WHERE ticket_event_id = ?', eventId)).map((r) => [r.seat_id, r.tier_id]));
	return { tiers, sectionTiers: sectionTiers as Record<string, string>, seatTiers: seatTiers as Record<string, string | null> };
}

/** Tickets sold and on sale (people and parking), for lists. */
async function counts(e: Pick<EventRow, 'id' | 'venue_id' | 'admission_capacity'>) {
	const { tiers, sectionTiers, seatTiers } = await pricing(e.id);
	const sections = await all<{ id: string; kind: string; capacity: number | null }>('SELECT id, kind, capacity FROM venue_sections WHERE venue_id = ?', e.venue_id);
	const seats = await all<{ id: string; section_id: string }>('SELECT id, section_id FROM venue_seats WHERE venue_id = ?', e.venue_id);
	let seating = 0;
	for (const s of sections) if (s.kind === 'ga' && sectionTiers[s.id]) seating += Number(s.capacity ?? 0);
	for (const x of seats) if (x.id in seatTiers ? seatTiers[x.id] : sectionTiers[x.section_id]) seating++;
	// General admission by count: its types' limits, capped by the event's limit if it has one.
	const admission = tiers.filter((t) => t.kind === 'admission');
	let admissionCap: number | null = 0;
	if (admission.length) {
		const caps = admission.map((t) => (t.capacity == null ? null : Number(t.capacity)));
		const typesCap = caps.includes(null) ? null : (caps as number[]).reduce((a, b) => a + b, 0);
		const eventCap = e.admission_capacity == null ? null : Number(e.admission_capacity);
		admissionCap = typesCap == null ? eventCap : eventCap == null ? typesCap : Math.min(typesCap, eventCap);
	}
	const parkingCapacity = tiers.filter((t) => t.kind === 'parking').reduce((a, t) => a + Number(t.capacity ?? 0), 0);
	const sold = await all<{ kind: string; n: number }>("SELECT kind, COUNT(*) n FROM ticket_items WHERE ticket_event_id = ? AND status = 'sold' GROUP BY kind", e.id);
	const n = (k: string) => Number(sold.find((r) => r.kind === k)?.n ?? 0);
	return {
		capacity: admissionCap == null ? null : seating + admissionCap,
		sold: n('admission'),
		parkingSold: n('parking'),
		parkingCapacity,
		hasChart: sections.length > 0
	};
}
type Counts = Awaited<ReturnType<typeof counts>>;

function summary(e: EventRow, c: Counts): TicketEventSummary {
	return {
		id: e.id,
		orgId: e.org_id,
		orgName: e.org_name,
		venueId: e.venue_id,
		venueName: e.venue_name,
		title: e.title,
		startsAt: e.starts_at,
		doorsAt: e.doors_at,
		status: e.status,
		code: e.code,
		matchId: e.match_id,
		...c
	};
}

const tierDto = (t: TierRow) => ({ id: t.id, name: t.name, priceCents: Number(t.price_cents), color: t.color, kind: t.kind, capacity: t.capacity == null ? null : Number(t.capacity), description: t.description });

// ---------- Staff ----------

/** An event as other parts of the app need it (supply requests): who runs it, when, where, how big. Checks the person can run its sales. */
export async function ticketEventBasics(user: SessionUser, eventId: string) {
	const e = await eventRow('id', eventId);
	await staff(user, e.org_id, true);
	const c = await counts(e);
	return { id: e.id, orgId: e.org_id, orgName: e.org_name, title: e.title, startsAt: e.starts_at, venueName: e.venue_name, venueAddress: e.venue_address, sold: c.sold, capacity: c.capacity };
}

export async function listTicketEvents(user: SessionUser, orgId: string): Promise<TicketEventSummary[]> {
	await staff(user, orgId, false);
	const ids = await all<{ id: string }>('SELECT id FROM ticket_events WHERE org_id = ? ORDER BY starts_at DESC', orgId);
	return Promise.all(ids.map(async (r) => {
		const e = await eventRow('id', r.id);
		return summary(e, await counts(e));
	}));
}

/** The organization's league games still to come, to sell tickets for. */
export async function ticketableMatches(user: SessionUser, orgId: string) {
	await staff(user, orgId, true);
	const rows = await all<{ id: string; starts_at: string; location_name: string | null; home: string | null; away: string | null; league: string; division: string }>(
		`SELECT m.id, m.starts_at, m.location_name, h.name home, a.name away, l.name league, d.name division
		 FROM matches m JOIN divisions d ON d.id = m.division_id JOIN leagues l ON l.id = d.league_id
		 LEFT JOIN teams h ON h.id = m.home_team_id LEFT JOIN teams a ON a.id = m.away_team_id
		 WHERE l.org_id = ? AND m.starts_at IS NOT NULL AND m.starts_at > ? AND m.home_team_id IS NOT NULL AND m.away_team_id IS NOT NULL
		 ORDER BY m.starts_at LIMIT 100`,
		orgId,
		now()
	);
	return rows.map((m) => ({ id: m.id, title: `${m.home} vs ${m.away}`, detail: `${m.league} · ${m.division}`, startsAt: m.starts_at, locationName: m.location_name }));
}

export async function createTicketEvent(user: SessionUser, orgId: string, input: Record<string, unknown>) {
	await staff(user, orgId, true);
	const venue = await get<{ id: string }>('SELECT id FROM venues WHERE id = ? AND org_id = ?', String(input.venueId ?? ''), orgId);
	if (!venue) throw badRequest('Pick one of your venues');
	let title = clean(input.title, 120);
	let startsAt = input.startsAt ? when(input.startsAt, 'Start') : '';
	let matchId: string | null = null;
	if (input.matchId) {
		const m = (await ticketableMatches(user, orgId)).find((x) => x.id === input.matchId);
		if (!m) throw badRequest('That game isn’t one of your upcoming league games');
		matchId = m.id;
		title ||= m.title;
		startsAt ||= m.startsAt;
	}
	if (!title) throw badRequest('Give the event a name');
	if (!startsAt) throw badRequest('Start must be a date and time');
	const eid = id('tev');
	const ts = now();
	await run(
		`INSERT INTO ticket_events (id, org_id, venue_id, match_id, code, title, description, starts_at, doors_at, max_per_order, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		eid,
		orgId,
		venue.id,
		matchId,
		secretToken(9),
		title,
		clean(input.description, 2000) || null,
		startsAt,
		input.doorsAt ? when(input.doorsAt, 'Doors') : null,
		maxPerOrder(input.maxPerOrder ?? 10),
		user.id,
		ts,
		ts
	);
	return ticketEventDetail(user, eid);
}

/** A whole number limit, or null (blank) for no limit. */
function limitOrNull(v: unknown, what: string) {
	if (v === null || v === '' || v === undefined) return null;
	const n = Number(v);
	if (!Number.isInteger(n) || n < 1 || n > 1_000_000) throw badRequest(`${what} must be a whole number, 1 or more`);
	return n;
}

function maxPerOrder(v: unknown) {
	const n = Number(v);
	if (!Number.isInteger(n) || n < 1 || n > 50) throw badRequest('Tickets per order must be 1 to 50');
	return n;
}

export async function ticketEventDetail(user: SessionUser, eventId: string): Promise<TicketEventDetail> {
	const e = await eventRow('id', eventId);
	const roles = await staff(user, e.org_id, false);
	await releaseExpired(e.id);
	const p = await pricing(e.id);
	const sales = await all<{ tier_id: string | null; tier_name: string; sold: number; cents: number }>(
		"SELECT tier_id, tier_name, COUNT(*) sold, SUM(price_cents) cents FROM ticket_items WHERE ticket_event_id = ? AND status = 'sold' GROUP BY tier_id, tier_name ORDER BY tier_name",
		e.id
	);
	const orders = await all<{ id: string; buyer_name: string; buyer_email: string; status: TicketOrderSummary['status']; price_cents: number; created_at: string; paid_at: string | null; n: number }>(
		`SELECT o.id, o.buyer_name, o.buyer_email, o.status, o.price_cents, o.created_at, o.paid_at, (SELECT COUNT(*) FROM ticket_items i WHERE i.order_id = o.id) n
		 FROM ticket_orders o WHERE o.ticket_event_id = ? AND o.status IN ('paid','pending','refunded') ORDER BY o.created_at DESC LIMIT 500`,
		e.id
	);
	return {
		...summary(e, await counts(e)),
		description: e.description,
		maxPerOrder: e.max_per_order,
		admissionCapacity: e.admission_capacity == null ? null : Number(e.admission_capacity),
		venue: await venueDetail(user, e.venue_id),
		tiers: p.tiers.map(tierDto),
		sectionTiers: p.sectionTiers,
		seatTiers: p.seatTiers,
		// Scanners get counts and the gate; buyers' names, emails and the money are for admins and ticketing staff.
		sales: canTicket(roles) ? sales.map((s) => ({ tierId: s.tier_id, name: s.tier_name, sold: Number(s.sold), priceCents: Number(s.cents) })) : [],
		grossCents: canTicket(roles) ? sales.reduce((a, s) => a + Number(s.cents), 0) : 0,
		orders: (canTicket(roles) ? orders : []).map((o) => ({ id: o.id, buyerName: o.buyer_name, buyerEmail: o.buyer_email, status: o.status, count: Number(o.n), priceCents: Number(o.price_cents), createdAt: o.created_at, paidAt: o.paid_at })),
		canManage: canTicket(roles),
		canScan: canScan(roles),
		checkedIn: Number((await get<{ n: number }>("SELECT COUNT(*) n FROM ticket_items WHERE ticket_event_id = ? AND status = 'sold' AND kind = 'admission' AND checked_in_at IS NOT NULL", e.id))!.n),
		paymentsReady: paymentProvider() !== null,
		supplyRequests: canTicket(roles) ? await supplyRequestsFor(e.id) : []
	};
}

export async function updateTicketEvent(user: SessionUser, eventId: string, input: Record<string, unknown>) {
	const e = await eventRow('id', eventId);
	await staff(user, e.org_id, true);
	if (input.title !== undefined) {
		const t = clean(input.title, 120);
		if (!t) throw badRequest('Give the event a name');
		await run('UPDATE ticket_events SET title = ? WHERE id = ?', t, eventId);
	}
	if (input.description !== undefined) await run('UPDATE ticket_events SET description = ? WHERE id = ?', clean(input.description, 2000) || null, eventId);
	if (input.startsAt !== undefined) {
		const starts = when(input.startsAt, 'Start');
		await run('UPDATE ticket_events SET starts_at = ? WHERE id = ?', starts, eventId);
		// The organization is paid once the event has happened: a new date moves that too.
		await run("UPDATE payout_transfers SET hold_until = ? WHERE source_kind = 'ticket_order' AND status IN ('held','failed') AND source_id IN (SELECT id FROM ticket_orders WHERE ticket_event_id = ?)", starts, eventId);
	}
	if (input.doorsAt !== undefined) await run('UPDATE ticket_events SET doors_at = ? WHERE id = ?', input.doorsAt ? when(input.doorsAt, 'Doors') : null, eventId);
	if (input.maxPerOrder !== undefined) await run('UPDATE ticket_events SET max_per_order = ? WHERE id = ?', maxPerOrder(input.maxPerOrder), eventId);
	if (input.admissionCapacity !== undefined) await run('UPDATE ticket_events SET admission_capacity = ? WHERE id = ?', limitOrNull(input.admissionCapacity, 'The admission limit'), eventId);
	if (input.status !== undefined && input.status !== e.status) {
		const s = input.status as TicketEventStatus;
		if (!STATUSES.includes(s)) throw badRequest('status must be draft, on_sale, closed or cancelled');
		if (s === 'on_sale') {
			if (!paymentProvider()) throw badRequest('Payments aren’t set up on this server yet');
			if (
				!(await get(
					"SELECT 1 FROM ticket_section_tiers WHERE ticket_event_id = ? UNION SELECT 1 FROM ticket_seat_tiers WHERE ticket_event_id = ? AND tier_id IS NOT NULL UNION SELECT 1 FROM ticket_tiers WHERE ticket_event_id = ? AND kind IN ('admission','parking')",
					eventId,
					eventId,
					eventId
				))
			)
				throw badRequest('Add a ticket type or price a section first');
		}
		if (s === 'draft' && (await get("SELECT 1 FROM ticket_items WHERE ticket_event_id = ? AND status IN ('held','sold')", eventId))) throw badRequest('Tickets are already sold. Close sales instead.');
		await run('UPDATE ticket_events SET status = ? WHERE id = ?', s, eventId);
		if (s === 'cancelled') await tellBuyersCancelled(eventId);
	}
	await run('UPDATE ticket_events SET updated_at = ? WHERE id = ?', now(), eventId);
	return ticketEventDetail(user, eventId);
}

export async function deleteTicketEvent(user: SessionUser, eventId: string) {
	const e = await eventRow('id', eventId);
	await staff(user, e.org_id, true);
	if (await get("SELECT 1 FROM ticket_items WHERE ticket_event_id = ? AND status IN ('held','sold')", eventId)) throw badRequest('Tickets are already sold. Cancel the event instead.');
	await run('DELETE FROM ticket_events WHERE id = ?', eventId);
}

/**
 * Replace the event's tiers and which tier each section (and any seat) sells at.
 * Tiers carry a `key`: an existing tier id, or any new name the request uses to
 * point sections and seats at it.
 */
export async function setPricing(
	user: SessionUser,
	eventId: string,
	input: { tiers?: unknown; sections?: unknown; seats?: unknown }
) {
	const e = await eventRow('id', eventId);
	await staff(user, e.org_id, true);
	if (!Array.isArray(input.tiers) || input.tiers.length > 30) throw badRequest('tiers must be a list (30 at most)');
	const tiers = input.tiers.map((t: Record<string, unknown>, i) => {
		const name = clean(t?.name, 40);
		const price = Number(t?.priceCents);
		if (!name) throw badRequest('Every ticket type needs a name');
		if (!Number.isInteger(price) || price < 0 || price > 100000_00) throw badRequest(`${name}: price must be whole cents, 0 or more`);
		const color = typeof t?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color.toLowerCase() : '#2f6fde';
		const kind: TicketKind = t?.kind === 'admission' || t?.kind === 'parking' ? t.kind : t?.kind === undefined || t?.kind === 'seating' ? 'seating' : (() => { throw badRequest('kind must be seating, admission or parking'); })();
		const capacity = kind === 'seating' ? null : limitOrNull(t?.capacity, `${name}: the limit`);
		if (kind === 'parking' && capacity == null) throw badRequest(`${name}: say how many cars the lot holds`);
		return { key: String(t?.key ?? t?.id ?? `new${i}`), name, price, color, kind, capacity, description: clean(t?.description, 200) || null, sort: i };
	});
	if (new Set(tiers.map((t) => t.key)).size !== tiers.length) throw badRequest('Tier keys must be different');
	const sectionIds = new Set((await all<{ id: string }>('SELECT id FROM venue_sections WHERE venue_id = ?', e.venue_id)).map((s) => s.id));
	const sections = Object.entries((input.sections ?? {}) as Record<string, unknown>).filter(([, k]) => k !== null && k !== '');
	for (const [sid, key] of sections) {
		if (!sectionIds.has(sid)) throw badRequest('That section isn’t at this venue');
		const tier = tiers.find((t) => t.key === key);
		if (!tier) throw badRequest('A section points at a tier that isn’t in the list');
		if (tier.kind !== 'seating') throw badRequest(`${tier.name} is sold by count, not by section`);
	}
	const seatEntries = Object.entries((input.seats ?? {}) as Record<string, unknown>);
	if (seatEntries.length > 60000) throw badRequest('Too many seat prices');
	if (seatEntries.length) {
		const known = new Set((await all<{ id: string }>('SELECT id FROM venue_seats WHERE venue_id = ?', e.venue_id)).map((s) => s.id));
		for (const [seatId, key] of seatEntries) {
			if (!known.has(seatId)) throw badRequest('That seat isn’t at this venue');
			if (key !== null && !tiers.some((t) => t.key === key && t.kind === 'seating')) throw badRequest('A seat points at a tier that isn’t a seating price');
		}
	}
	await tx(async () => {
		const existing = new Set((await all<{ id: string }>('SELECT id FROM ticket_tiers WHERE ticket_event_id = ?', eventId)).map((t) => t.id));
		const ids = new Map<string, string>();
		for (const t of tiers) {
			if (existing.has(t.key)) {
				await run('UPDATE ticket_tiers SET name = ?, price_cents = ?, color = ?, sort = ?, kind = ?, capacity = ?, description = ? WHERE id = ?', t.name, t.price, t.color, t.sort, t.kind, t.capacity, t.description, t.key);
				ids.set(t.key, t.key);
			} else {
				const tid = id('tier');
				await run('INSERT INTO ticket_tiers (id, ticket_event_id, name, price_cents, color, sort, kind, capacity, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', tid, eventId, t.name, t.price, t.color, t.sort, t.kind, t.capacity, t.description);
				ids.set(t.key, tid);
			}
		}
		const keep = [...ids.values()];
		const sold = await get<{ name: string }>(
			`SELECT t.name FROM ticket_tiers t WHERE t.ticket_event_id = ? AND t.id NOT IN (${inList(keep)}) AND t.kind <> 'seating' AND EXISTS (SELECT 1 FROM ticket_items i WHERE i.tier_id = t.id AND i.status IN ('held','sold'))`,
			eventId,
			...keep
		);
		if (sold) throw badRequest(`${sold.name} has tickets sold, so it can’t be removed. Set its limit to what’s sold to stop selling it.`);
		await run(`DELETE FROM ticket_tiers WHERE ticket_event_id = ? AND id NOT IN (${inList(keep)})`, eventId, ...keep);
		await run('DELETE FROM ticket_section_tiers WHERE ticket_event_id = ?', eventId);
		for (const [sid, key] of sections) await run('INSERT INTO ticket_section_tiers (ticket_event_id, section_id, tier_id) VALUES (?, ?, ?)', eventId, sid, ids.get(String(key))!);
		await run('DELETE FROM ticket_seat_tiers WHERE ticket_event_id = ?', eventId);
		for (let i = 0; i < seatEntries.length; i += 400) {
			const chunk = seatEntries.slice(i, i + 400);
			await run(
				`INSERT INTO ticket_seat_tiers (ticket_event_id, seat_id, tier_id) VALUES ${chunk.map(() => '(?, ?, ?)').join(',')}`,
				...chunk.flatMap(([seatId, key]) => [eventId, seatId, key === null ? null : ids.get(String(key))!])
			);
		}
		await run('UPDATE ticket_events SET updated_at = ? WHERE id = ?', now(), eventId);
	});
	return ticketEventDetail(user, eventId);
}

// ---------- Public sale page ----------

/** Held and sold tickets of each admission or parking type, and all general admission sold by count. */
async function typeUsage(eventId: string) {
	const rows = await all<{ tier_id: string; kind: string; n: number }>(
		`SELECT i.tier_id, t.kind, COUNT(*) n FROM ticket_items i JOIN ticket_tiers t ON t.id = i.tier_id
		 WHERE i.ticket_event_id = ? AND i.status IN ('held','sold') AND t.kind IN ('admission','parking') GROUP BY i.tier_id, t.kind`,
		eventId
	);
	return { byTier: Object.fromEntries(rows.map((r) => [r.tier_id, Number(r.n)])) as Record<string, number>, admission: rows.filter((r) => r.kind === 'admission').reduce((a, r) => a + Number(r.n), 0) };
}

export async function publicTicketEvent(code: string): Promise<PublicTicketEvent> {
	if (!/^[\w-]{6,40}$/.test(code)) throw notFound('Event not found');
	const e = await eventRow('code', code);
	if (e.status === 'draft') throw notFound('Event not found');
	await releaseExpired(e.id);
	const fp = await feePercentFor({ org_id: e.org_id });
	const p = await pricing(e.id);
	const venue = (await get<{ id: string; image_at: string | null; image_width: number | null; image_height: number | null }>('SELECT id, image_at, image_width, image_height FROM venues WHERE id = ?', e.venue_id))!;
	const sections = await all<{ id: string; name: string; kind: 'reserved' | 'ga'; color: string; shape: string; capacity: number | null }>('SELECT id, name, kind, color, shape, capacity FROM venue_sections WHERE venue_id = ? ORDER BY sort, created_at', e.venue_id);
	const seats = await all<{ id: string; section_id: string; row_label: string; seat_label: string; x: number; y: number; accessible: number }>('SELECT id, section_id, row_label, seat_label, x, y, accessible FROM venue_seats WHERE venue_id = ? ORDER BY sort', e.venue_id);
	const taken = new Set((await all<{ seat_id: string }>("SELECT seat_id FROM ticket_items WHERE ticket_event_id = ? AND seat_id IS NOT NULL AND status IN ('held','sold')", e.id)).map((r) => r.seat_id));
	const gaUsed = Object.fromEntries((await all<{ section_id: string; n: number }>("SELECT section_id, COUNT(*) n FROM ticket_items WHERE ticket_event_id = ? AND seat_id IS NULL AND status IN ('held','sold') GROUP BY section_id", e.id)).map((r) => [r.section_id, Number(r.n)]));
	const out: PublicTicketSection[] = sections.map((s) => {
		const sectionTier = p.sectionTiers[s.id] ?? null;
		const list = seats
			.filter((x) => x.section_id === s.id)
			.map((x) => {
				const tierId = x.id in p.seatTiers ? p.seatTiers[x.id] : sectionTier;
				return { id: x.id, row: x.row_label, seat: x.seat_label, x: Number(x.x), y: Number(x.y), accessible: !!x.accessible, tierId, taken: taken.has(x.id) };
			});
		const available = s.kind === 'ga' ? (sectionTier ? Math.max(0, Number(s.capacity ?? 0) - (gaUsed[s.id] ?? 0)) : 0) : list.filter((x) => x.tierId && !x.taken).length;
		return { id: s.id, name: s.name, kind: s.kind, color: s.color, points: JSON.parse(s.shape), tierId: sectionTier, available, seats: list };
	});
	const onSale = e.status === 'on_sale' && Date.parse(e.starts_at) > Date.now() && paymentProvider() !== null;
	const used = await typeUsage(e.id);
	const admissionLeft = e.admission_capacity == null ? null : Math.max(0, Number(e.admission_capacity) - used.admission);
	return {
		code: e.code,
		title: e.title,
		description: e.description,
		orgName: e.org_name,
		venueName: e.venue_name,
		venueAddress: e.venue_address,
		startsAt: e.starts_at,
		doorsAt: e.doors_at,
		timeZone: await eventTimeZone(e.id),
		status: e.status,
		maxPerOrder: e.max_per_order,
		onSale,
		imageUrl: imageUrl(venue),
		imageWidth: venue.image_width,
		imageHeight: venue.image_height,
		tiers: p.tiers.map((t) => {
			let available: number | null = null;
			if (t.kind !== 'seating') {
				const own = t.capacity == null ? null : Math.max(0, Number(t.capacity) - (used.byTier[t.id] ?? 0));
				available = t.kind === 'admission' && admissionLeft != null ? (own == null ? admissionLeft : Math.min(own, admissionLeft)) : own;
			}
			return { ...tierDto(t), priceCents: charged(Number(t.price_cents), fp).charged, available };
		}),
		sections: out,
		admissionLeft
	};
}

/** Events on sale now, soonest first: for the apps' "Tickets" list. */
export async function onSaleEvents(q?: string | null): Promise<TicketEventSummary[]> {
	const like = q ? `%${q.trim().slice(0, 60)}%` : null;
	const rows = await all<{ id: string }>(
		`SELECT e.id FROM ticket_events e JOIN organizations o ON o.id = e.org_id JOIN venues v ON v.id = e.venue_id
		 WHERE e.status = 'on_sale' AND e.starts_at > ?${like ? ' AND (e.title ILIKE ? OR o.name ILIKE ? OR v.name ILIKE ? OR o.city ILIKE ?)' : ''}
		 ORDER BY e.starts_at LIMIT 50`,
		now(),
		...(like ? [like, like, like, like] : [])
	);
	return Promise.all(rows.map(async (r) => {
		const e = await eventRow('id', r.id);
		return summary(e, await counts(e));
	}));
}

// ---------- Orders ----------

/** "101 · Row C, seat 4" or "North Lawn · General admission", in the reader's language. */
export const seatLabel = (section: string, row: string | null, seat: string | null) =>
	row && seat ? t('{0} · Row {1}, seat {2}', [section, row, seat]) : t('{0} · General admission', [section]);

/** Any ticket's label: a seat, a general-admission area, a ticket type ("General admission · Adult") or a parking pass ("Parking · Lot A"). */
export const itemLabel = (kind: string, section: string | null, row: string | null, seat: string | null, tierName: string) =>
	kind === 'parking' ? t('Parking · {0}', [tierName]) : section ? seatLabel(section, row, seat) : t('General admission · {0}', [tierName]);

/**
 * Place an order: hold the seats (and general-admission spots), then send the
 * buyer to pay. Returns the order's access token once; only its hash is kept.
 */
export async function placeOrder(
	user: SessionUser | null,
	code: string,
	input: { seats?: unknown; ga?: unknown; types?: unknown; name?: unknown; email?: unknown },
	base: string
): Promise<PlacedOrder> {
	const e = await eventRow('code', code);
	if (e.status !== 'on_sale' || Date.parse(e.starts_at) <= Date.now()) throw badRequest('Tickets aren’t on sale for this event');
	await requireNotFrozen({ org_id: e.org_id });
	const provider = paymentProvider();
	if (!provider) throw badRequest('Payments aren’t set up on this server yet');
	const name = clean(input.name, 80) || (user?.name ?? '');
	const email = typeof input.email === 'string' && input.email.trim() ? input.email.trim().slice(0, 200) : (user?.email ?? '');
	if (!name) throw badRequest('Add your name for the tickets');
	if (!validEmail(email)) throw badRequest('Add an email to send the tickets to');
	const seatIds = Array.isArray(input.seats) ? [...new Set(input.seats.map(String))] : [];
	const ga = Array.isArray(input.ga)
		? (input.ga as Record<string, unknown>[]).map((g) => ({ sectionId: String(g?.sectionId ?? ''), qty: Number(g?.qty) })).filter((g) => g.qty > 0)
		: [];
	// General admission and parking sold by count: [{ tierId, qty }].
	const types = Array.isArray(input.types)
		? (input.types as Record<string, unknown>[]).map((g) => ({ tierId: String(g?.tierId ?? ''), qty: Number(g?.qty) })).filter((g) => g.qty > 0)
		: [];
	if ([...ga, ...types].some((g) => !Number.isInteger(g.qty))) throw badRequest('Ticket counts must be whole numbers');
	const typeKinds = new Map((await all<{ id: string; kind: TicketKind }>('SELECT id, kind FROM ticket_tiers WHERE ticket_event_id = ?', e.id)).map((t) => [t.id, t.kind]));
	for (const g of types) if (!typeKinds.has(g.tierId) || typeKinds.get(g.tierId) === 'seating') throw badRequest('That ticket type isn’t on sale');
	const people = seatIds.length + ga.reduce((a, g) => a + g.qty, 0) + types.filter((g) => typeKinds.get(g.tierId) === 'admission').reduce((a, g) => a + g.qty, 0);
	const cars = types.filter((g) => typeKinds.get(g.tierId) === 'parking').reduce((a, g) => a + g.qty, 0);
	if (!people && !cars) throw badRequest('Pick at least one ticket');
	if (people > e.max_per_order) throw badRequest(`You can buy up to ${e.max_per_order} tickets at a time`);
	if (cars > e.max_per_order) throw badRequest(`You can buy up to ${e.max_per_order} parking passes at a time`);

	const fp = await feePercentFor({ org_id: e.org_id });
	const orderId = id('tko');
	// The order's key: in the buyer's links and emails.
	const token = await orderKey(orderId);
	const ts = now();
	const holdUntil = new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString();

	await releaseExpired(e.id);
	// One buyer can't sit on a section: at most two unpaid checkouts per event for an email or account.
	const open = await get<{ n: number }>(
		"SELECT COUNT(*)::int n FROM ticket_orders WHERE ticket_event_id = ? AND status = 'pending' AND (LOWER(buyer_email) = LOWER(?) OR (buyer_user_id IS NOT NULL AND buyer_user_id = ?))",
		e.id,
		email,
		user?.id ?? ''
	);
	if ((open?.n ?? 0) >= 2) throw badRequest('You already have tickets waiting at checkout for this event. Finish paying for those, or try again in half an hour when they’re let go.');
	const items = await tx(async () => {
		const p = await pricing(e.id);
		const tierById = new Map(p.tiers.map((t) => [t.id, t]));
		const list: { kind: 'admission' | 'parking'; sectionId: string | null; seatId: string | null; tierId: string; tierName: string; label: string; price: number; charged: number }[] = [];
		if (seatIds.length) {
			const seats = await all<{ id: string; section_id: string; row_label: string; seat_label: string; section_name: string; kind: string }>(
				`SELECT x.id, x.section_id, x.row_label, x.seat_label, s.name section_name, s.kind FROM venue_seats x JOIN venue_sections s ON s.id = x.section_id
				 WHERE x.venue_id = ? AND x.id IN (${inList(seatIds)})`,
				e.venue_id,
				...seatIds
			);
			if (seats.length !== seatIds.length) throw badRequest('Some of those seats aren’t at this venue');
			for (const s of seats) {
				const tierId = s.id in p.seatTiers ? p.seatTiers[s.id] : (p.sectionTiers[s.section_id] ?? null);
				const tier = tierId ? tierById.get(tierId) : undefined;
				if (!tier) throw badRequest(`Row ${s.row_label}, seat ${s.seat_label} in ${s.section_name} isn’t on sale`);
				const price = Number(tier.price_cents);
				list.push({ kind: 'admission', sectionId: s.section_id, seatId: s.id, tierId: tier.id, tierName: tier.name, label: `${s.section_name} · ${s.row_label}-${s.seat_label}`, price, charged: charged(price, fp).charged });
			}
		}
		for (const g of ga) {
			// Lock the section's price row so two buyers can't both take the last spots.
			const row = await get<{ tier_id: string; capacity: number | null; name: string; kind: string }>(
				`SELECT t.tier_id, s.capacity, s.name, s.kind FROM ticket_section_tiers t JOIN venue_sections s ON s.id = t.section_id
				 WHERE t.ticket_event_id = ? AND t.section_id = ? FOR UPDATE OF t`,
				e.id,
				g.sectionId
			);
			if (!row || row.kind !== 'ga') throw badRequest('That general-admission area isn’t on sale');
			const used = Number((await get<{ n: number }>("SELECT COUNT(*) n FROM ticket_items WHERE ticket_event_id = ? AND section_id = ? AND seat_id IS NULL AND status IN ('held','sold')", e.id, g.sectionId))!.n);
			const left = Number(row.capacity ?? 0) - used;
			if (g.qty > left) throw new ApiError(409, 'sold_out', left > 0 ? `Only ${left} left in ${row.name}` : `${row.name} is sold out`);
			const tier = tierById.get(row.tier_id)!;
			const price = Number(tier.price_cents);
			for (let i = 0; i < g.qty; i++) list.push({ kind: 'admission', sectionId: g.sectionId, seatId: null, tierId: tier.id, tierName: tier.name, label: `${row.name} · GA`, price, charged: charged(price, fp).charged });
		}
		if (types.some((g) => typeKinds.get(g.tierId) === 'admission') && e.admission_capacity != null) {
			// Lock the event so two buyers can't both take the last general admission.
			await get('SELECT id FROM ticket_events WHERE id = ? FOR UPDATE', e.id);
		}
		for (const g of types) {
			const tier = (await get<TierRow>('SELECT id, name, price_cents, color, kind, capacity, description FROM ticket_tiers WHERE id = ? AND ticket_event_id = ? FOR UPDATE', g.tierId, e.id))!;
			const usage = await typeUsage(e.id);
			let left = tier.capacity == null ? Infinity : Number(tier.capacity) - (usage.byTier[tier.id] ?? 0);
			if (tier.kind === 'admission' && e.admission_capacity != null) {
				const pending = list.filter((x) => x.seatId === null && x.sectionId === null && x.kind === 'admission').length;
				left = Math.min(left, Number(e.admission_capacity) - usage.admission - pending);
			}
			if (g.qty > left) throw new ApiError(409, 'sold_out', left > 0 ? `Only ${left} left of ${tier.name}` : `${tier.name} is sold out`);
			const price = Number(tier.price_cents);
			const kind = tier.kind === 'parking' ? 'parking' : 'admission';
			for (let i = 0; i < g.qty; i++) list.push({ kind, sectionId: null, seatId: null, tierId: tier.id, tierName: tier.name, label: tier.name, price, charged: charged(price, fp).charged });
		}
		const priceTotal = list.reduce((a, x) => a + x.price, 0);
		const chargedTotal = list.reduce((a, x) => a + x.charged, 0);
		const platform = list.reduce((a, x) => a + charged(x.price, fp).platform, 0);
		await run(
			`INSERT INTO ticket_orders (id, ticket_event_id, buyer_user_id, buyer_name, buyer_email, access_hash, price_cents, charged_cents, platform_cents, processing_cents, fee_percent, hold_until, created_at, locale)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			orderId,
			e.id,
			user?.id ?? null,
			name,
			email,
			hash(token),
			priceTotal,
			chargedTotal,
			platform,
			chargedTotal - priceTotal - platform,
			fp,
			holdUntil,
			ts,
			user?.locale ?? requestLocale()
		);
		try {
			for (const x of list)
				await run(
					`INSERT INTO ticket_items (id, order_id, ticket_event_id, section_id, seat_id, tier_id, tier_name, label, price_cents, charged_cents, created_at, kind)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					id('tki'),
					orderId,
					e.id,
					x.sectionId,
					x.seatId,
					x.tierId,
					x.tierName,
					x.label,
					x.price,
					x.charged,
					ts,
					x.kind
				);
		} catch (err) {
			if ((err as { code?: string })?.code === '23505') throw new ApiError(409, 'seat_taken', 'Someone just took one of those seats. Pick another.');
			throw err;
		}
		return list;
	});

	const chargedTotal = items.reduce((a, x) => a + x.charged, 0);
	const orderUrl = `${base}/t/${e.code}/order/${orderId}?token=${token}`;
	if (chargedTotal === 0 || provider === 'test') {
		await markOrderPaid(orderId, chargedTotal === 0 ? 'free' : 'test', null, base);
		return { orderId, token, url: orderUrl, status: 'paid' };
	}
	// One Checkout line per tier and price, so the receipt reads like the order.
	const groups = new Map<string, { name: string; amount: number; qty: number }>();
	for (const x of items) {
		const k = `${x.tierName}|${x.charged}`;
		const g = groups.get(k) ?? { name: `${e.title} · ${x.tierName}`, amount: x.charged, qty: 0 };
		g.qty++;
		groups.set(k, g);
	}
	const form: Record<string, string> = {
		mode: 'payment',
		customer_email: email,
		client_reference_id: orderId,
		'metadata[ticket_order]': orderId,
		// From now (just before the Stripe call), not from when the hold began.
		expires_at: String(Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60),
		success_url: `${orderUrl}&session={CHECKOUT_SESSION_ID}`,
		cancel_url: `${base}/t/${e.code}?cancel=${orderId}&token=${token}`
	};
	[...groups.values()].forEach((g, i) => {
		form[`line_items[${i}][price_data][currency]`] = 'usd';
		form[`line_items[${i}][price_data][product_data][name]`] = g.name;
		form[`line_items[${i}][price_data][product_data][description]`] = `${e.venue_name} · ${e.org_name}`;
		form[`line_items[${i}][price_data][unit_amount]`] = String(g.amount);
		form[`line_items[${i}][quantity]`] = String(g.qty);
	});
	try {
		const session = await stripe<{ id: string; url: string }>('POST', '/checkout/sessions', form);
		await run('UPDATE ticket_orders SET checkout_id = ? WHERE id = ?', session.id, orderId);
		return { orderId, token, url: session.url, status: 'pending' };
	} catch (err) {
		await releaseOrder(orderId);
		throw err;
	}
}

/** Paid (Stripe webhook, return page, test provider or a free order): the tickets are the buyer's. */
export async function markOrderPaid(orderId: string, method: string, checkoutId: string | null, base?: string) {
	const o = await get<{ status: string; ticket_event_id: string }>('SELECT status, ticket_event_id FROM ticket_orders WHERE id = ?', orderId);
	if (!o || o.status === 'paid' || o.status === 'refunded') return;
	const ts = now();
	const conflicts: string[] = [];
	await tx(async () => {
		await run("UPDATE ticket_orders SET status = 'paid', method = ?, paid_at = ?, checkout_id = COALESCE(?, checkout_id) WHERE id = ?", method, ts, checkoutId, orderId);
		await run("UPDATE ticket_items SET status = 'sold' WHERE order_id = ? AND status = 'held'", orderId);
	});
	// A payment that landed after its hold ran out: take the seats back if nobody else has.
	for (const item of await all<{ id: string; label: string }>("SELECT id, label FROM ticket_items WHERE order_id = ? AND status = 'released'", orderId)) {
		try {
			await run("UPDATE ticket_items SET status = 'sold' WHERE id = ?", item.id);
		} catch (err) {
			if ((err as { code?: string })?.code !== '23505') throw err;
			await run("UPDATE ticket_items SET status = 'refunded' WHERE id = ?", item.id);
			conflicts.push(item.label);
		}
	}
	// The organization's share, sent on once the event starts (payouts.ts).
	if (method === 'card' || method === 'test') await (await import('./payouts.ts')).recordTicketEarning(orderId).catch((err) => console.error('[payouts] record', orderId, err));
	// Every sold ticket gets its QR code, and the buyer gets them by email.
	await issueTickets(orderId);
	await sendTicketsEmail(orderId, base).catch((err) => console.error('[tickets] email', orderId, err));
	if (conflicts.length) {
		const e = (await get<{ org_id: string; title: string }>('SELECT org_id, title FROM ticket_events WHERE id = ?', o.ticket_event_id))!;
		const to = (await all<{ user_id: string }>("SELECT DISTINCT user_id FROM org_roles WHERE org_id = ? AND role IN ('admin','ticketing')", e.org_id)).map((r) => r.user_id);
		await notify(to, { kind: 'payment', title: tl('Refund needed: {0}', [e.title]), body: tl('A late payment came in for seats that were sold again: {0}. Refund it in Stripe.', [conflicts.join(', ')]) });
	}
}

/**
 * Cancelled: nothing is paid out to the organization for it (payouts.ts checks), and every buyer
 * hears right away. Staff then refund each order (or all of them) from the event page.
 */
async function tellBuyersCancelled(eventId: string) {
	const e = (await get<{ title: string; org_name: string }>('SELECT e.title, o.name org_name FROM ticket_events e JOIN organizations o ON o.id = e.org_id WHERE e.id = ?', eventId))!;
	for (const o of await all<{ buyer_email: string; buyer_name: string; buyer_user_id: string | null }>("SELECT buyer_email, buyer_name, buyer_user_id FROM ticket_orders WHERE ticket_event_id = ? AND status = 'paid'", eventId)) {
		await sendEmail({
			to: o.buyer_email,
			subject: t('Cancelled: {0}', [e.title]),
			text: t('{0} cancelled {1}. Your tickets won’t be used, and {0} will refund you to the card you paid with.', [e.org_name, e.title]),
			html: ''
		}).catch((err) => console.error('[tickets] cancel email', err));
		if (o.buyer_user_id) await notify([o.buyer_user_id], { kind: 'payment', title: tl('Cancelled: {0}', [e.title]), body: tl('{0} will refund your tickets.', [e.org_name]) });
	}
}

/** Staff give an order back: the card is refunded, the tickets stop working, the buyer is told. */
export async function refundTicketOrder(user: SessionUser, orderId: string) {
	const o = await get<{ id: string; status: string; method: string | null; checkout_id: string | null; ticket_event_id: string; price_cents: number; buyer_email: string; buyer_user_id: string | null }>(
		'SELECT id, status, method, checkout_id, ticket_event_id, price_cents, buyer_email, buyer_user_id FROM ticket_orders WHERE id = ?',
		orderId
	);
	if (!o) throw notFound('Order not found');
	const e = await eventRow('id', o.ticket_event_id);
	await staff(user, e.org_id, true);
	await refundOrderNow(o.id);
	return ticketEventDetail(user, e.id);
}

/** The refund itself, for the organization's ticketing staff (above) or Somos Sports staff. */
export async function refundOrderNow(orderId: string) {
	const o = (await get<{ id: string; status: string; method: string | null; checkout_id: string | null; ticket_event_id: string; buyer_email: string; buyer_user_id: string | null }>(
		'SELECT id, status, method, checkout_id, ticket_event_id, buyer_email, buyer_user_id FROM ticket_orders WHERE id = ?',
		orderId
	))!;
	const e = await eventRow('id', o.ticket_event_id);
	if (o.status === 'refunded') return;
	if (o.status !== 'paid') throw badRequest('Only paid orders can be refunded');
	if (o.method === 'card') {
		if (!o.checkout_id) throw badRequest('This payment can’t be found in Stripe');
		await refundCheckout(o.checkout_id, `order-${o.id}`);
	}
	await markOrderRefunded(o.id);
	await sendEmail({ to: o.buyer_email, subject: t('Refunded: {0}', [e.title]), text: t('Your order for {0} was refunded to the card you paid with. Your tickets no longer work.', [e.title]), html: '' }).catch((err) =>
		console.error('[tickets] refund email', err)
	);
	if (o.buyer_user_id) await notify([o.buyer_user_id], { kind: 'payment', title: tl('Refunded: {0}', [e.title]), body: tl('Your tickets were refunded.') });
}

/** Every paid order for a cancelled event, refunded in one go. */
export async function refundAllTickets(user: SessionUser, eventId: string) {
	const e = await eventRow('id', eventId);
	await staff(user, e.org_id, true);
	if (e.status !== 'cancelled') throw badRequest('Cancel the event first');
	for (const o of await all<{ id: string }>("SELECT id FROM ticket_orders WHERE ticket_event_id = ? AND status = 'paid'", eventId)) await refundTicketOrder(user, o.id);
	return ticketEventDetail(user, eventId);
}

/** Refunded (by staff, or in Stripe): the order and its tickets are void, and the organization's share comes back. */
export async function markOrderRefunded(orderId: string) {
	const res = await run("UPDATE ticket_orders SET status = 'refunded' WHERE id = ? AND status = 'paid'", orderId);
	if (!res.changes) return;
	await run("UPDATE ticket_items SET status = 'refunded' WHERE order_id = ? AND status = 'sold'", orderId);
	await (await import('./payouts.ts')).takeBackEarning('ticket_order', orderId);
}

/** The buyer backed out of paying, or the checkout expired: the seats go back on sale. */
export async function releaseOrder(orderId: string) {
	await tx(async () => {
		const r = await run("UPDATE ticket_orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'", orderId);
		if (r.changes) await run("UPDATE ticket_items SET status = 'released' WHERE order_id = ? AND status = 'held'", orderId);
	});
}

async function orderRow(orderId: string) {
	const o = await get<{ id: string; ticket_event_id: string; buyer_user_id: string | null; access_hash: string; checkout_id: string | null; status: string }>('SELECT id, ticket_event_id, buyer_user_id, access_hash, checkout_id, status FROM ticket_orders WHERE id = ?', orderId);
	if (!o) throw notFound('Order not found');
	return o;
}

/** The buyer: signed in as the buyer, or holding the order's link. */
async function requireBuyer(user: SessionUser | null, orderId: string, token: string | null) {
	const o = await orderRow(orderId);
	if (user && o.buyer_user_id === user.id) return o;
	if (token && (await checkOrderKey(orderId, token))) return o;
	if (token) {
		const a = Buffer.from(hash(token), 'hex');
		const b = Buffer.from(o.access_hash, 'hex');
		if (a.length === b.length && timingSafeEqual(a, b)) return o;
	}
	throw notFound('Order not found');
}

export async function buyerOrder(user: SessionUser | null, orderId: string, token: string | null): Promise<TicketOrder> {
	await requireBuyer(user, orderId, token);
	return orderDto(orderId);
}

async function orderDto(orderId: string): Promise<TicketOrder> {
	await releaseExpired();
	const o = (await get<{ id: string; status: TicketOrder['status']; buyer_name: string; buyer_email: string; charged_cents: number; hold_until: string; code: string; event_id: string; title: string; starts_at: string; org_name: string; venue_name: string; venue_address: string | null }>(
		`SELECT o.id, o.status, o.buyer_name, o.buyer_email, o.charged_cents, o.hold_until, e.code, e.id event_id, e.title, e.starts_at, g.name org_name, v.name venue_name, v.address venue_address
		 FROM ticket_orders o JOIN ticket_events e ON e.id = o.ticket_event_id JOIN organizations g ON g.id = e.org_id JOIN venues v ON v.id = e.venue_id WHERE o.id = ?`,
		orderId
	))!;
	const itemRows = () => all<{ id: string; kind: 'admission' | 'parking'; section_name: string | null; tier_name: string; charged_cents: number; row_label: string | null; seat_label: string | null; status: string; qr_nonce: string | null; checked_in_at: string | null }>(
		`SELECT i.id, i.kind, s.name section_name, i.tier_name, i.charged_cents, x.row_label, x.seat_label, i.status, i.qr_nonce, i.checked_in_at
		 FROM ticket_items i LEFT JOIN venue_sections s ON s.id = i.section_id LEFT JOIN venue_seats x ON x.id = i.seat_id
		 WHERE i.order_id = ? AND i.status <> 'refunded' ORDER BY i.kind, s.name, x.sort, i.tier_name, i.created_at`,
		orderId
	);
	const paid = o.status === 'paid';
	// Paid before tickets had codes (or a code was voided): issue them now.
	if (paid && (await get("SELECT 1 FROM ticket_items WHERE order_id = ? AND status = 'sold' AND qr_hash IS NULL", orderId))) await issueTickets(orderId);
	const items = await itemRows();
	const full = paid ? await orderTickets(orderId) : null;
	const links = full ? ticketLinks(full) : null;
	const base = publicBase();
	const passes = new Map<string, PassTicket>((full?.tickets ?? []).map((tk) => [tk.itemId, tk]));
	return {
		id: o.id,
		code: o.code,
		status: o.status,
		eventTitle: o.title,
		orgName: o.org_name,
		venueName: o.venue_name,
		venueAddress: o.venue_address,
		startsAt: o.starts_at,
		timeZone: await eventTimeZone(o.event_id),
		buyerName: o.buyer_name,
		buyerEmail: o.buyer_email,
		totalCents: Number(o.charged_cents),
		holdUntil: o.hold_until,
		items: await Promise.all(
			items.map(async (i) => {
				const pass = passes.get(i.id);
				return {
					id: i.id,
					kind: i.kind,
					label: itemLabel(i.kind, i.section_name, i.row_label, i.seat_label, i.tier_name),
					sectionName: i.section_name ?? i.tier_name,
					row: i.row_label,
					seat: i.seat_label,
					tierName: i.tier_name,
					priceCents: Number(i.charged_cents),
					qr: paid && i.status === 'sold' && i.qr_nonce ? await qrPayload(i.id, i.qr_nonce) : null,
					appleWalletUrl: pass && links ? links.apple(i.id) : null,
					googleWalletUrl: pass ? googleWalletUrl([pass], base) : null,
					checkedInAt: i.checked_in_at
				};
			})
		),
		pdfUrl: links && full?.tickets.length ? links.pdf : null
	};
}

/** For a ticket's QR image, pass or the order PDF: the order it's in, if the caller is its buyer. */
export async function buyerItem(user: SessionUser | null, itemId: string, key: string | null) {
	const item = await get<{ order_id: string }>("SELECT order_id FROM ticket_items WHERE id = ? AND status = 'sold' AND qr_nonce IS NOT NULL", itemId);
	if (!item) throw notFound('Ticket not found');
	await requireBuyer(user, item.order_id, key);
	const full = await orderTickets(item.order_id);
	const ticket = full?.tickets.find((tk) => tk.itemId === itemId);
	if (!full || !ticket) throw notFound('Ticket not found');
	return { order: full, ticket };
}

export async function buyerOrderTickets(user: SessionUser | null, orderId: string, key: string | null) {
	await requireBuyer(user, orderId, key);
	const full = await orderTickets(orderId);
	if (!full || !full.tickets.length) throw notFound('These tickets aren’t ready yet');
	return full;
}

/** The buyer asks for the tickets email again (a few times an hour at most). */
export async function resendTickets(user: SessionUser | null, orderId: string, key: string | null, base: string) {
	await requireBuyer(user, orderId, key);
	await limit(`ticket-email:${orderId}`, { max: 3, window: 60 * 60 });
	if (!(await sendTicketsEmail(orderId, base))) throw badRequest('These tickets aren’t ready yet');
	return { sent: true };
}

/** Back from Stripe: confirm with Stripe directly in case the webhook is late. */
export async function confirmOrder(user: SessionUser | null, orderId: string, token: string | null, sessionId: string | null) {
	const o = await requireBuyer(user, orderId, token);
	// The apps come back without the session id; the order already knows it.
	if (sessionId && sessionId !== o.checkout_id) return orderDto(orderId);
	if (o.status === 'pending') await settleWithStripe(orderId, o.checkout_id);
	return orderDto(orderId);
}

/** Ask Stripe whether a pending order's checkout was paid, so a slow webhook never loses a paid order. */
async function settleWithStripe(orderId: string, checkoutId: string | null): Promise<boolean> {
	if (paymentProvider() !== 'stripe' || !checkoutId || !/^cs_[\w]+$/.test(checkoutId)) return false;
	const s = await stripe<{ payment_status: string }>('GET', `/checkout/sessions/${checkoutId}`).catch(() => null);
	if (s?.payment_status !== 'paid') return false;
	await markOrderPaid(orderId, 'card', checkoutId);
	return true;
}

/** The buyer cancelled at checkout: let the seats go now rather than in half an hour. */
export async function cancelOrder(user: SessionUser | null, orderId: string, token: string | null) {
	const o = await requireBuyer(user, orderId, token);
	if (o.status === 'pending') {
		// Never let paid seats go: check first, close the checkout, then check again in case it was paid meanwhile.
		if (await settleWithStripe(orderId, o.checkout_id)) return orderDto(orderId);
		if (o.checkout_id && paymentProvider() === 'stripe') {
			const closed = await stripe('POST', `/checkout/sessions/${o.checkout_id}/expire`).then(() => true, () => false);
			if (!closed && (await settleWithStripe(orderId, o.checkout_id))) return orderDto(orderId);
			if (!closed) return orderDto(orderId); // Stripe is unreachable: the half-hour hold expiry cleans up.
		}
		await releaseOrder(orderId);
	}
	return orderDto(orderId);
}

/** Orders you placed while signed in, newest first. */
export async function myTicketOrders(user: SessionUser): Promise<TicketOrder[]> {
	const rows = await all<{ id: string }>("SELECT id FROM ticket_orders WHERE buyer_user_id = ? AND status IN ('paid','pending','refunded') ORDER BY created_at DESC LIMIT 100", user.id);
	return Promise.all(rows.map((r) => orderDto(r.id)));
}

