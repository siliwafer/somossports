import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { seed } from '../scripts/seed.ts';
import { get, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { addOrgRole } from '../src/lib/server/orgs.ts';
import { venueSummaries, updateSection } from '../src/lib/server/venues.ts';
import { stripeWebhook, grossUp, defaultFeePercent } from '../src/lib/server/payments.ts';
import {
	createTicketEvent,
	ticketEventDetail,
	updateTicketEvent,
	deleteTicketEvent,
	setPricing,
	publicTicketEvent,
	placeOrder,
	buyerOrder,
	cancelOrder,
	myTicketOrders,
	listTicketEvents,
	onSaleEvents,
	ticketableMatches
} from '../src/lib/server/tickets.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const orgId = async () => (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
const BASE = 'http://localhost';
const code = (err: unknown) => (err as ApiError).code;

let org: string;
let eventId: string;
let eventCode: string;
let ids: { s101: string; s102: string; lawn: string; seatA1: string; seatA2: string; seatB1: string; premiumSeat: string; blockedSeat: string };

before(async () => {
	await seed(':memory:');
	org = await orgId();
});
after(async () => {
	await closeDb();
});

test('ticketed events: staff set one up with tiers by section and seat overrides', async () => {
	const admin = await as('rec.admin');
	const venue = (await venueSummaries(org)).find((v) => v.name === 'Central Park Stadium')!;
	await assert.rejects(createTicketEvent(await as('ana'), org, { venueId: venue.id, title: 'x', startsAt: inDays(7) }), ApiError, 'families cannot');
	await assert.rejects(createTicketEvent(admin, org, { venueId: 'ven_nope', title: 'x', startsAt: inDays(7) }), ApiError);
	await assert.rejects(createTicketEvent(admin, org, { venueId: venue.id, startsAt: inDays(7) }), ApiError, 'needs a name');
	assert.ok(Array.isArray(await ticketableMatches(admin, org)));

	let e = await createTicketEvent(admin, org, { venueId: venue.id, title: 'Spring Cup Final', startsAt: inDays(14), maxPerOrder: 8 });
	eventId = e.id;
	eventCode = e.code;
	assert.equal(e.status, 'draft');
	assert.ok(e.code.length >= 12, 'the sale link is unguessable');
	await assert.rejects(publicTicketEvent(e.code), ApiError, 'drafts are not public');
	await assert.rejects(updateTicketEvent(admin, e.id, { status: 'on_sale' }), ApiError, 'no prices yet');

	const sec = (n: string) => e.venue.sections.find((s) => s.name === n)!;
	const s101 = sec('101');
	ids = {
		s101: s101.id,
		s102: sec('102').id,
		lawn: sec('North Lawn').id,
		seatA1: s101.seats.find((x) => x.row === 'A' && x.seat === '1')!.id,
		seatA2: s101.seats.find((x) => x.row === 'A' && x.seat === '2')!.id,
		seatB1: s101.seats.find((x) => x.row === 'B' && x.seat === '1')!.id,
		premiumSeat: s101.seats.find((x) => x.row === 'A' && x.seat === '9')!.id,
		blockedSeat: s101.seats.find((x) => x.row === 'A' && x.seat === '10')!.id
	};
	await assert.rejects(setPricing(admin, e.id, { tiers: [{ key: 'a', name: 'A', priceCents: -5 }], sections: {} }), ApiError);
	await assert.rejects(setPricing(admin, e.id, { tiers: [{ key: 'a', name: 'A', priceCents: 500 }], sections: { [ids.s101]: 'zzz' } }), ApiError, 'unknown tier');
	e = await setPricing(admin, e.id, {
		tiers: [
			{ key: 'premium', name: 'Premium', priceCents: 4000, color: '#E0592A' },
			{ key: 'standard', name: 'Standard', priceCents: 2500 },
			{ key: 'lawn', name: 'Lawn', priceCents: 1000 }
		],
		sections: { [ids.s101]: 'standard', [ids.s102]: 'premium', [ids.lawn]: 'lawn' },
		seats: { [ids.premiumSeat]: 'premium', [ids.blockedSeat]: null }
	});
	assert.equal(e.tiers.length, 3);
	const premium = e.tiers.find((t) => t.name === 'Premium')!;
	assert.equal(premium.priceCents, 4000, 'staff see their own price');
	assert.equal(e.sectionTiers[ids.s102], premium.id);
	assert.equal(e.seatTiers[ids.blockedSeat], null);
	// 144 + 144 - 1 blocked seat + 300 on the lawn.
	assert.equal(e.capacity, 144 + 144 - 1 + 300);

	// Re-saving keeps tier ids (sold tickets stay attached) and renames.
	e = await setPricing(admin, e.id, {
		tiers: e.tiers.map((t) => ({ key: t.id, name: t.name === 'Lawn' ? 'Lawn seats' : t.name, priceCents: t.priceCents, color: t.color })),
		sections: Object.fromEntries(Object.entries(e.sectionTiers)),
		seats: e.seatTiers
	});
	assert.equal(e.tiers.find((t) => t.id === premium.id)?.name, 'Premium');
	assert.ok(e.tiers.some((t) => t.name === 'Lawn seats'));

	e = await updateTicketEvent(admin, e.id, { status: 'on_sale' });
	assert.equal(e.status, 'on_sale');
	assert.ok((await listTicketEvents(admin, org)).some((x) => x.id === e.id));
	assert.ok((await onSaleEvents('Spring Cup')).some((x) => x.id === e.id));
});

test('the sale page shows buyer totals and what is left', async () => {
	const p = await publicTicketEvent(eventCode);
	assert.ok(p.onSale);
	const fee = defaultFeePercent();
	const premium = p.tiers.find((t) => t.name === 'Premium')!;
	assert.equal(premium.priceCents, grossUp(4000, fee).charged, 'buyers see the total with fees in');
	assert.ok(premium.priceCents > 4000);
	const s101 = p.sections.find((s) => s.id === ids.s101)!;
	assert.equal(s101.seats.find((x) => x.id === ids.premiumSeat)!.tierId, premium.id, 'a seat can sell at another tier');
	assert.equal(s101.seats.find((x) => x.id === ids.blockedSeat)!.tierId, null, 'a seat can be kept off sale');
	assert.equal(s101.available, 143);
	assert.equal(p.sections.find((s) => s.id === ids.lawn)!.available, 300);
	assert.equal(p.sections.find((s) => s.name === '103')!.tierId, null, 'unpriced sections are not on sale');
});

test('buying: guests and members, held seats, sold-out areas, no double sales', async () => {
	const admin = await as('rec.admin');
	// A guest buys two seats and three lawn spots (test payments confirm at once).
	const placed = await placeOrder(null, eventCode, { seats: [ids.seatA1, ids.seatA2], ga: [{ sectionId: ids.lawn, qty: 3 }], name: 'Casey Guest', email: 'casey@example.com' }, BASE);
	assert.equal(placed.status, 'paid');
	assert.ok(placed.url.startsWith(`${BASE}/t/${eventCode}/order/${placed.orderId}?token=`));
	const order = await buyerOrder(null, placed.orderId, placed.token);
	assert.equal(order.items.length, 5);
	assert.equal(order.status, 'paid');
	const fee = defaultFeePercent();
	assert.equal(order.totalCents, 2 * grossUp(2500, fee).charged + 3 * grossUp(1000, fee).charged);
	assert.ok(order.items.some((i) => i.label.includes('Row A, seat 1')));
	await assert.rejects(buyerOrder(null, placed.orderId, 'wrong-token'), ApiError);
	await assert.rejects(buyerOrder(null, placed.orderId, null), ApiError);

	// Staff see their prices, never the buyer's total.
	const d = await ticketEventDetail(admin, eventId);
	assert.equal(d.sold, 5);
	assert.equal(d.grossCents, 2 * 2500 + 3 * 1000);
	const line = d.orders.find((o) => o.id === placed.orderId)!;
	assert.equal(line.priceCents, 2 * 2500 + 3 * 1000);
	assert.equal(line.count, 5);
	assert.ok(!/"(charged|platform|processing|total|fee)\w*":/i.test(JSON.stringify(d)), 'no fees or buyer totals in the staff view');

	// The same seat can't be sold twice, even when two buyers race for it.
	await assert.rejects(placeOrder(null, eventCode, { seats: [ids.seatA1], name: 'Late', email: 'late@example.com' }, BASE), (err) => code(err) === 'seat_taken');
	const race = await Promise.allSettled([
		placeOrder(null, eventCode, { seats: [ids.seatB1], name: 'One', email: 'one@example.com' }, BASE),
		placeOrder(null, eventCode, { seats: [ids.seatB1], name: 'Two', email: 'two@example.com' }, BASE)
	]);
	assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
	assert.equal(code((race.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason), 'seat_taken');

	// Seats that aren't on sale, too many tickets, missing details.
	await assert.rejects(placeOrder(null, eventCode, { seats: [ids.blockedSeat], name: 'X', email: 'x@example.com' }, BASE), ApiError);
	await assert.rejects(placeOrder(null, eventCode, { ga: [{ sectionId: ids.lawn, qty: 9 }], name: 'X', email: 'x@example.com' }, BASE), ApiError, 'over the per-order limit');
	await assert.rejects(placeOrder(null, eventCode, { ga: [{ sectionId: ids.lawn, qty: 1 }], name: 'X', email: 'not-an-email' }, BASE), ApiError);
	await assert.rejects(placeOrder(null, eventCode, { name: 'X', email: 'x@example.com' }, BASE), ApiError, 'nothing picked');

	// General admission stops at capacity.
	await updateSection(admin, ids.lawn, { capacity: 5 });
	await assert.rejects(placeOrder(null, eventCode, { ga: [{ sectionId: ids.lawn, qty: 3 }], name: 'X', email: 'x@example.com' }, BASE), (err) => code(err) === 'sold_out' && /Only 2 left/.test((err as Error).message));
	await placeOrder(null, eventCode, { ga: [{ sectionId: ids.lawn, qty: 2 }], name: 'X', email: 'x@example.com' }, BASE);
	assert.equal((await publicTicketEvent(eventCode)).sections.find((s) => s.id === ids.lawn)!.available, 0);

	// A signed-in buyer: name and email come from the account, and the order is theirs.
	const marco = await as('marco');
	const mine = await placeOrder(marco, eventCode, { seats: [ids.premiumSeat] }, BASE);
	const list = await myTicketOrders(marco);
	assert.equal(list[0].id, mine.orderId);
	assert.equal(list[0].buyerEmail, marco.email);
	assert.equal(list[0].totalCents, grossUp(4000, fee).charged, 'the override seat sells at Premium');
	assert.equal((await buyerOrder(marco, mine.orderId, null)).status, 'paid');
});

test('holds run out, cancelled checkouts let seats go, and Stripe confirms payments', async () => {
	const admin = await as('rec.admin');
	const seat = (await publicTicketEvent(eventCode)).sections.find((s) => s.id === ids.s102)!.seats[0];
	// A checkout that's still open: the seat is held.
	const held = await placeOrder(null, eventCode, { seats: [seat.id], name: 'Pending', email: 'p@example.com' }, BASE);
	await run("UPDATE ticket_orders SET status = 'pending', method = NULL, paid_at = NULL WHERE id = ?", held.orderId);
	await run("UPDATE ticket_items SET status = 'held' WHERE order_id = ?", held.orderId);
	assert.ok((await publicTicketEvent(eventCode)).sections.find((s) => s.id === ids.s102)!.seats.find((x) => x.id === seat.id)!.taken);
	// The buyer backs out: it's free again.
	assert.equal((await cancelOrder(null, held.orderId, held.token)).status, 'cancelled');
	assert.ok(!(await publicTicketEvent(eventCode)).sections.find((s) => s.id === ids.s102)!.seats.find((x) => x.id === seat.id)!.taken);

	// A hold that runs out expires on its own.
	const again = await placeOrder(null, eventCode, { seats: [seat.id], name: 'Slow', email: 's@example.com' }, BASE);
	await run("UPDATE ticket_orders SET status = 'pending', method = NULL, paid_at = NULL, hold_until = ? WHERE id = ?", new Date(Date.now() - 60_000).toISOString(), again.orderId);
	await run("UPDATE ticket_items SET status = 'held' WHERE order_id = ?", again.orderId);
	assert.ok(!(await publicTicketEvent(eventCode)).sections.find((s) => s.id === ids.s102)!.seats.find((x) => x.id === seat.id)!.taken);
	assert.equal((await buyerOrder(null, again.orderId, again.token)).status, 'expired');

	// Stripe's webhook (signed) marks a pending order paid.
	const third = await placeOrder(null, eventCode, { seats: [seat.id], name: 'Card', email: 'c@example.com' }, BASE);
	await run("UPDATE ticket_orders SET status = 'pending', method = NULL, paid_at = NULL WHERE id = ?", third.orderId);
	await run("UPDATE ticket_items SET status = 'held' WHERE order_id = ?", third.orderId);
	process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
	const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_test_1', client_reference_id: third.orderId, payment_status: 'paid' } } });
	const t = Math.floor(Date.now() / 1000);
	const sig = `t=${t},v1=${createHmac('sha256', 'whsec_test').update(`${t}.${raw}`).digest('hex')}`;
	await assert.rejects(stripeWebhook(raw, `t=${t},v1=${'0'.repeat(64)}`), ApiError, 'bad signatures are refused');
	await stripeWebhook(raw, sig);
	delete process.env.STRIPE_WEBHOOK_SECRET;
	assert.equal((await buyerOrder(null, third.orderId, third.token)).status, 'paid');
	assert.ok((await ticketEventDetail(admin, eventId)).orders.some((o) => o.id === third.orderId && o.status === 'paid'));
});

test('free tickets, who can run sales, and closing', async () => {
	const admin = await as('rec.admin');
	const venue = (await venueSummaries(org))[0];
	let free = await createTicketEvent(admin, org, { venueId: venue.id, title: 'Open practice', startsAt: inDays(3) });
	const lawn = free.venue.sections.find((s) => s.kind === 'ga')!;
	free = await setPricing(admin, free.id, { tiers: [{ key: 'free', name: 'Free', priceCents: 0 }], sections: { [lawn.id]: 'free' } });
	await updateTicketEvent(admin, free.id, { status: 'on_sale' });
	const p = await publicTicketEvent(free.code);
	assert.equal(p.tiers[0].priceCents, 0, 'no fee on free tickets');
	const o = await placeOrder(null, free.code, { ga: [{ sectionId: lawn.id, qty: 2 }], name: 'Fan', email: 'fan@example.com' }, BASE);
	assert.equal(o.status, 'paid');
	assert.equal((await buyerOrder(null, o.orderId, o.token)).totalCents, 0);

	// Scanners can see sales but not change them; outsiders see nothing.
	await addOrgRole(admin, org, 'ana@demo.somossports.com', 'scanner');
	const ana = await as('ana');
	assert.equal((await ticketEventDetail(ana, eventId)).canManage, false);
	await assert.rejects(setPricing(ana, eventId, { tiers: [], sections: {} }), ApiError);
	await assert.rejects(updateTicketEvent(ana, eventId, { status: 'closed' }), ApiError);
	await assert.rejects(ticketEventDetail(await as('coach.dana'), eventId), ApiError);

	// Sold events can't go back to draft or be deleted; closing stops sales.
	await assert.rejects(updateTicketEvent(admin, eventId, { status: 'draft' }), ApiError);
	await assert.rejects(deleteTicketEvent(admin, eventId), ApiError);
	await updateTicketEvent(admin, eventId, { status: 'closed' });
	assert.equal((await publicTicketEvent(eventCode)).onSale, false);
	await assert.rejects(placeOrder(null, eventCode, { ga: [{ sectionId: ids.lawn, qty: 1 }], name: 'X', email: 'x@example.com' }, BASE), ApiError);
	// An unsold draft can be deleted.
	const draft = await createTicketEvent(admin, org, { venueId: venue.id, title: 'Maybe', startsAt: inDays(30) });
	await deleteTicketEvent(admin, draft.id);
});
