import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail, type SessionUser } from '../src/lib/server/auth.ts';
import { createVenue } from '../src/lib/server/venues.ts';
import { grossUp, defaultFeePercent } from '../src/lib/server/payments.ts';
import { createTicketEvent, setPricing, updateTicketEvent, publicTicketEvent, placeOrder, buyerOrder, buyerOrderTickets, ticketEventDetail, onSaleEvents } from '../src/lib/server/tickets.ts';
import { scanTicket, scanLog } from '../src/lib/server/checkin.ts';
import { ticketsPdf } from '../src/lib/server/ticketmail.ts';
import { orderKey } from '../src/lib/server/ticketcodes.ts';
import { addOrgRole } from '../src/lib/server/orgs.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const BASE = 'http://localhost';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
const code = (err: unknown) => (err as ApiError).code;

let admin: SessionUser;
let org: string;
let gym: { id: string; code: string };
let tiers: Record<string, string>;

before(async () => {
	await seed(':memory:');
	admin = await as('rec.admin');
	org = (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;
});
after(async () => {
	await closeDb();
});

const buy = (types: { tierId: string; qty: number }[], extra: Record<string, unknown> = {}) =>
	placeOrder(null, gym.code, { types, name: 'Jamie Fan', email: 'jamie@example.com', ...extra }, BASE);

test('a venue with no chart sells general admission by type, with limits', async () => {
	// A gym with no seating chart at all.
	const venue = await createVenue(admin, org, { name: 'Recreation Center Gym', address: '2645 Alameda de las Pulgas' });
	assert.equal(venue.sections.length, 0);
	let e = await createTicketEvent(admin, org, { venueId: venue.id, title: 'Winter Finals', startsAt: inDays(9), maxPerOrder: 8 });
	await assert.rejects(updateTicketEvent(admin, e.id, { status: 'on_sale' }), ApiError, 'nothing to sell yet');
	await assert.rejects(setPricing(admin, e.id, { tiers: [{ key: 'p', name: 'Lot A', kind: 'parking', priceCents: 500 }], sections: {} }), ApiError, 'a lot needs its spaces');
	await assert.rejects(setPricing(admin, e.id, { tiers: [{ key: 'a', name: 'Adult', kind: 'bleachers', priceCents: 500 }], sections: {} }), ApiError);
	e = await setPricing(admin, e.id, {
		tiers: [
			{ key: 'adult', name: 'Adult', kind: 'admission', priceCents: 800 },
			{ key: 'child', name: 'Child (under 12)', kind: 'admission', priceCents: 400, capacity: 5 },
			{ key: 'lotA', name: 'Lot A', kind: 'parking', priceCents: 1000, capacity: 3 },
			{ key: 'overflow', name: 'Overflow lot', kind: 'parking', priceCents: 500, capacity: 50 }
		],
		sections: {}
	});
	e = await updateTicketEvent(admin, e.id, { admissionCapacity: 12, status: 'on_sale' });
	gym = { id: e.id, code: e.code };
	tiers = Object.fromEntries(e.tiers.map((t) => [t.name, t.id]));
	assert.equal(e.hasChart, false);
	assert.equal(e.admissionCapacity, 12);
	assert.equal(e.capacity, 12, 'adult is unlimited, so the event limit is the capacity');
	assert.equal(e.parkingCapacity, 53);
	assert.ok((await onSaleEvents('Winter Finals')).some((x) => x.id === e.id));

	const p = await publicTicketEvent(e.code);
	assert.equal(p.sections.length, 0);
	const adult = p.tiers.find((t) => t.name === 'Adult')!;
	assert.equal(adult.kind, 'admission');
	assert.equal(adult.priceCents, grossUp(800, defaultFeePercent()).charged, 'buyers see totals');
	assert.equal(adult.available, 12);
	assert.equal(p.tiers.find((t) => t.name === 'Child (under 12)')!.available, 5);
	assert.equal(p.tiers.find((t) => t.name === 'Lot A')!.available, 3);
	assert.equal(p.admissionLeft, 12);

	// A family: two adults, three children.
	const placed = await buy([{ tierId: tiers.Adult, qty: 2 }, { tierId: tiers['Child (under 12)'], qty: 3 }]);
	const order = await buyerOrder(null, placed.orderId, placed.token);
	assert.equal(order.items.length, 5);
	assert.ok(order.items.every((i) => i.kind === 'admission' && i.qr));
	assert.ok(order.items.some((i) => i.label === 'General admission · Adult'));
	assert.equal(order.items.find((i) => i.label.includes('Child'))!.sectionName, 'Child (under 12)');

	// The child type has 2 left, and the event 7.
	await assert.rejects(buy([{ tierId: tiers['Child (under 12)'], qty: 3 }]), (err) => code(err) === 'sold_out' && /Only 2 left/.test((err as Error).message));
	await buy([{ tierId: tiers.Adult, qty: 7 }]);
	const after = await publicTicketEvent(e.code);
	assert.equal(after.admissionLeft, 0);
	assert.equal(after.tiers.find((t) => t.name === 'Adult')!.available, 0, 'the event limit applies to every type');
	await assert.rejects(buy([{ tierId: tiers.Adult, qty: 1 }]), (err) => code(err) === 'sold_out');
	await assert.rejects(buy([{ tierId: tiers.Adult, qty: 9 }]), ApiError, 'over the per-order limit');
	await assert.rejects(buy([{ tierId: 'tier_nope', qty: 1 }]), ApiError);

	// Staff see sales at their prices.
	const d = await ticketEventDetail(admin, e.id);
	assert.equal(d.sold, 12);
	assert.equal(d.grossCents, 9 * 800 + 3 * 400);
});

test('parking: several lots, each selling out on its own, with or without tickets', async () => {
	// Parking on its own (a parent dropping off).
	const only = await buy([{ tierId: tiers['Lot A'], qty: 1 }]);
	const order = await buyerOrder(null, only.orderId, only.token);
	assert.equal(order.items.length, 1);
	assert.equal(order.items[0].kind, 'parking');
	assert.equal(order.items[0].label, 'Parking · Lot A');
	// Lot A has 2 spaces left; overflow still has plenty.
	await assert.rejects(buy([{ tierId: tiers['Lot A'], qty: 3 }]), (err) => code(err) === 'sold_out');
	await buy([{ tierId: tiers['Lot A'], qty: 2 }]);
	await assert.rejects(buy([{ tierId: tiers['Lot A'], qty: 1 }]), (err) => /Lot A is sold out/.test((err as Error).message));
	const p = await publicTicketEvent(gym.code);
	assert.equal(p.tiers.find((t) => t.name === 'Lot A')!.available, 0);
	assert.equal(p.tiers.find((t) => t.name === 'Overflow lot')!.available, 50);
	// Parking doesn't count against the admission limit (admission is sold out).
	await buy([{ tierId: tiers['Overflow lot'], qty: 2 }]);
	const d = await ticketEventDetail(admin, gym.id);
	assert.equal(d.parkingSold, 5);
	assert.equal(d.sold, 12, 'parking is counted apart from people');

	// Parking added to seats at the chart event.
	const show = (await onSaleEvents('Spring Showcase'))[0];
	await setPricing(admin, show.id, {
		tiers: [
			...(await ticketEventDetail(admin, show.id)).tiers.map((t) => ({ key: t.id, name: t.name, priceCents: t.priceCents, color: t.color, kind: t.kind, capacity: t.capacity })),
			{ key: 'p', name: 'Stadium lot', kind: 'parking', priceCents: 800, capacity: 100 }
		],
		sections: (await ticketEventDetail(admin, show.id)).sectionTiers
	});
	const ev = await publicTicketEvent(show.code);
	const seat = ev.sections.flatMap((s) => s.seats.filter((x) => x.tierId && !x.taken))[0];
	const lot = ev.tiers.find((t) => t.kind === 'parking')!;
	const both = await placeOrder(null, show.code, { seats: [seat.id], types: [{ tierId: lot.id, qty: 1 }], name: 'Ray', email: 'ray@example.com' }, BASE);
	const bothOrder = await buyerOrder(null, both.orderId, both.token);
	assert.deepEqual(bothOrder.items.map((i) => i.kind).sort(), ['admission', 'parking']);
	// The PDF has a page for the parking pass too.
	const pdf = await ticketsPdf(await buyerOrderTickets(null, both.orderId, both.token));
	assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 2);
	assert.match(pdf.toString('latin1'), /PARKING PASS/);
	// A ticket type in use can't be deleted.
	await assert.rejects(setPricing(admin, gym.id, { tiers: [{ key: tiers.Adult, name: 'Adult', kind: 'admission', priceCents: 800 }], sections: {} }), ApiError);
	// Sections can only be priced with seating types.
	await assert.rejects(
		setPricing(admin, show.id, { tiers: [{ key: 'p', name: 'Lot', kind: 'parking', priceCents: 800, capacity: 10 }], sections: { [ev.sections[0].id]: 'p' } }),
		ApiError
	);
});

test('the scanner picks Entry or Parking; the wrong kind is refused', async () => {
	await addOrgRole(admin, org, 'ana@demo.somossports.com', 'scanner');
	const scanner = await as('ana');
	const placed = await buy([{ tierId: tiers['Overflow lot'], qty: 1 }]);
	const order = await buyerOrder(null, placed.orderId, placed.token);
	const pass = order.items[0];

	const atDoor = await scanTicket(scanner, gym.id, { code: pass.qr, mode: 'entry' });
	assert.equal(atDoor.result, 'wrong_kind');
	assert.match(atDoor.message, /parking pass/i);
	assert.equal(atDoor.mode, 'entry');
	const atLot = await scanTicket(scanner, gym.id, { code: pass.qr, mode: 'parking' });
	assert.equal(atLot.result, 'admitted');
	assert.equal(atLot.ticket!.kind, 'parking');
	assert.equal(atLot.ticket!.label, 'Parking · Overflow lot');
	assert.equal(atLot.mode, 'parking');
	assert.equal(atLot.sold, 5 + 1, 'parking counts cars');
	assert.equal(atLot.checkedIn, 1);
	assert.equal((await scanTicket(scanner, gym.id, { code: pass.qr, mode: 'parking' })).result, 'already_used');

	// An admission ticket at the parking entrance.
	const famRow = await get<{ order_id: string }>("SELECT order_id FROM ticket_items WHERE ticket_event_id = ? AND kind = 'admission' LIMIT 1", gym.id);
	const fam = await buyerOrder(null, famRow!.order_id, await orderKey(famRow!.order_id));
	const atLot2 = await scanTicket(scanner, gym.id, { code: fam.items[0].qr, mode: 'parking' });
	assert.equal(atLot2.result, 'wrong_kind');
	const inDoor = await scanTicket(scanner, gym.id, { code: fam.items[0].qr });
	assert.equal(inDoor.result, 'admitted', 'entry is the default mode');
	assert.equal(inDoor.sold, 12);
	assert.equal((await scanLog(scanner, gym.id, 'parking')).checkedIn, 1);
	assert.equal((await scanLog(scanner, gym.id)).checkedIn, 1);
	assert.ok((await scanLog(scanner, gym.id)).scans.some((s) => s.kind === 'parking' && s.result === 'wrong_kind'));
});
