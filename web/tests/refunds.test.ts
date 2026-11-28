import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { outbox } from '../src/lib/server/email.ts';
import { createTeamCharge, startCheckout, markLine, refundLine } from '../src/lib/server/payments.ts';
import { sendTransfer } from '../src/lib/server/payouts.ts';
import { venueSummaries } from '../src/lib/server/venues.ts';
import { createTicketEvent, setPricing, updateTicketEvent, placeOrder, refundTicketOrder, refundAllTickets, ticketEventDetail } from '../src/lib/server/tickets.ts';
import { createTrip, chargeTrip } from '../src/lib/server/trips.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const BASE = 'http://localhost';
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('dues paid by card can be refunded by the coach, never just overwritten', async () => {
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = (await get<{ id: string }>("SELECT id FROM teams WHERE name = 'Bayside Thunder U12G'"))!.id;
	const charge = await createTeamCharge(dana, thunder, { kind: 'dues', title: 'Refundable dues', amountCents: 5000 });
	const line = charge.lines.find((l) => l.householdId === ana.householdId)!;
	await startCheckout(ana, line.id, BASE); // the test provider pays at once
	await assert.rejects(markLine(dana, line.id, 'due'), /Refund it instead/);
	await assert.rejects(refundLine(ana, line.id), ApiError, 'families can’t refund themselves');
	const after = await refundLine(dana, line.id);
	assert.equal(after.lines.find((l) => l.id === line.id)!.status, 'refunded');
	assert.equal((await get<{ status: string }>("SELECT status FROM payout_transfers WHERE source_kind = 'payment' AND source_id = ?", line.id))?.status, 'reversed', 'the team’s share is never sent');
	assert.ok(await get("SELECT 1 FROM notifications WHERE kind = 'payment' AND user_id = ? AND title LIKE 'Refunded%'", ana.id));
	await assert.rejects(startCheckout(ana, line.id, BASE), ApiError, 'a refunded line can’t be paid again by mistake');
});

test('a trip is charged once, however many times the button is pressed', async () => {
	const dana = await as('coach.dana');
	const thunder = (await get<{ id: string }>("SELECT id FROM teams WHERE name = 'Bayside Thunder U12G'"))!.id;
	const trip = await createTrip(dana, thunder, { title: 'Away tournament' });
	await chargeTrip(dana, trip.id, { amountCents: 30000, split: true });
	await assert.rejects(chargeTrip(dana, trip.id, { amountCents: 30000, split: true }), /already asked/);
	assert.equal(Number((await get<{ n: number }>("SELECT COUNT(*) n FROM charges WHERE title = 'Away tournament: travel'"))!.n), 1);
});

test('ticket refunds void the tickets; a cancelled event pays nothing out and tells buyers', async () => {
	const admin = await as('rec.admin');
	const org = (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;
	const venue = (await venueSummaries(org))[0];
	let e = await createTicketEvent(admin, org, { venueId: venue.id, title: 'Refund Cup', startsAt: inDays(5) });
	const lawn = e.venue.sections.find((s) => s.kind === 'ga')!;
	e = await setPricing(admin, e.id, { tiers: [{ key: 'ga', name: 'Lawn', priceCents: 1500 }], sections: { [lawn.id]: 'ga' } });
	await updateTicketEvent(admin, e.id, { status: 'on_sale' });
	const one = await placeOrder(null, e.code, { ga: [{ sectionId: lawn.id, qty: 2 }], name: 'Pat Buyer', email: 'pat.buyer@example.com' }, BASE);
	const two = await placeOrder(null, e.code, { ga: [{ sectionId: lawn.id, qty: 1 }], name: 'Sam Buyer', email: 'sam.buyer@example.com' }, BASE);

	await refundTicketOrder(admin, one.orderId);
	assert.equal((await get<{ status: string }>('SELECT status FROM ticket_orders WHERE id = ?', one.orderId))!.status, 'refunded');
	assert.equal(Number((await get<{ n: number }>("SELECT COUNT(*) n FROM ticket_items WHERE order_id = ? AND status = 'refunded'", one.orderId))!.n), 2, 'the tickets stop working at the gate');
	assert.ok(outbox.some((m) => m.to === 'pat.buyer@example.com' && /Refunded/.test(m.subject)));

	// Moving the date moves when the organization is paid.
	const later = inDays(9);
	await updateTicketEvent(admin, e.id, { startsAt: later });
	const t2 = (await get<{ id: string; hold_until: string }>("SELECT id, hold_until FROM payout_transfers WHERE source_kind = 'ticket_order' AND source_id = ?", two.orderId))!;
	assert.equal(t2.hold_until, later);

	// Cancelled: buyers hear, and the money stays put even after the hold time.
	const before = outbox.length;
	await updateTicketEvent(admin, e.id, { status: 'cancelled' });
	assert.ok(outbox.slice(before).some((m) => m.to === 'sam.buyer@example.com' && /Cancelled/.test(m.subject)));
	await run('UPDATE payout_transfers SET hold_until = ? WHERE id = ?', inDays(-1), t2.id);
	assert.equal(await sendTransfer(t2.id), false);
	const d = await refundAllTickets(admin, e.id);
	assert.ok(d.orders.every((o) => o.status === 'refunded'));
	await assert.rejects(refundTicketOrder(await as('ana'), two.orderId), ApiError, 'only ticketing staff refund');
	assert.ok((await ticketEventDetail(admin, e.id)).orders.length >= 2);
});
