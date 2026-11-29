import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail, type SessionUser } from '../src/lib/server/auth.ts';
import { addOrgRole, createOrg } from '../src/lib/server/orgs.ts';
import { createVenue, createSection } from '../src/lib/server/venues.ts';
import { onSaleEvents, publicTicketEvent, placeOrder, buyerOrder, createTicketEvent, setPricing, updateTicketEvent } from '../src/lib/server/tickets.ts';
import { reissueTicket } from '../src/lib/server/ticketcodes.ts';
import { scanTicket, scanLog, undoCheckIn, scannableEvents } from '../src/lib/server/checkin.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const BASE = 'http://localhost';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const orgId = async () => (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
const square: [number, number][] = [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4], [0.1, 0.4]];

let eventId: string;
let code: string;
let admin: SessionUser;
let scanner: SessionUser;

async function buy(eventCode: string, seats: number, ga: number) {
	const ev = await publicTicketEvent(eventCode);
	const open = ev.sections.flatMap((s) => s.seats.filter((x) => x.tierId && !x.taken)).slice(0, seats).map((x) => x.id);
	const lawn = ev.sections.find((s) => s.kind === 'ga' && s.tierId);
	const placed = await placeOrder(null, eventCode, { seats: open, ga: ga && lawn ? [{ sectionId: lawn.id, qty: ga }] : [], name: 'Sam Fan', email: 'sam@example.com' }, BASE);
	return buyerOrder(null, placed.orderId, placed.token);
}

/** A small event of its own (a lawn only), in the given organization. */
async function sideEvent(owner: SessionUser, org: string, title: string) {
	const venue = await createVenue(owner, org, { name: `${title} Field` });
	const v = await createSection(owner, venue.id, { name: 'Lawn', kind: 'ga', capacity: 50, points: square });
	const e = await createTicketEvent(owner, org, { venueId: venue.id, title, startsAt: inDays(5) });
	await setPricing(owner, e.id, { tiers: [{ key: 'ga', name: 'GA', priceCents: 500 }], sections: { [v.sections[0].id]: 'ga' } });
	await updateTicketEvent(owner, e.id, { status: 'on_sale' });
	return e;
}

before(async () => {
	await seed(':memory:');
	const ev = (await onSaleEvents('Spring Showcase'))[0];
	eventId = ev.id;
	code = ev.code;
	admin = await as('rec.admin');
	await addOrgRole(admin, await orgId(), 'ana@demo.somossports.com', 'scanner');
	scanner = await as('ana');
});
after(async () => {
	await closeDb();
});

test('a scan checks a ticket in once; a second scan says when, where and by whom', async () => {
	const order = await buy(code, 2, 1);
	const [a, b, lawn] = order.items;
	assert.ok((await scannableEvents(scanner)).some((e) => e.id === eventId), 'scanners see the events they can scan');
	assert.deepEqual(await scannableEvents(await as('coach.dana')), []);

	const first = await scanTicket(scanner, eventId, { code: a.qr, gate: 'North gate' });
	assert.equal(first.result, 'admitted');
	assert.ok(first.ok);
	assert.equal(first.ticket!.holder, 'Sam Fan');
	assert.match(first.ticket!.label, /Row [A-Z]+, seat \d+/);
	assert.equal(first.checkedIn, 1);

	const again = await scanTicket(admin, eventId, { code: a.qr, gate: 'South gate' });
	assert.equal(again.result, 'already_used');
	assert.equal(again.ok, false);
	assert.equal(again.gate, 'North gate', 'shows where it was first used');
	assert.equal(again.checkedInBy, 'Ana Rivera');
	assert.ok(again.checkedInAt);
	assert.match(again.message, /North gate/);
	assert.equal(again.checkedIn, 1, 'a second scan does not count twice');

	// Two gates scanning the same ticket at once: only one lets it in.
	const race = await Promise.all([scanTicket(scanner, eventId, { code: b.qr }), scanTicket(admin, eventId, { code: b.qr })]);
	assert.deepEqual(race.map((r) => r.result).sort(), ['admitted', 'already_used']);

	// A cracked screen: the 8-character code under the QR works too, for this event.
	const typed = await scanTicket(scanner, eventId, { code: lawn.id.slice(-8).toLowerCase() });
	assert.equal(typed.result, 'admitted');
	assert.match(typed.ticket!.label, /General admission/);
	assert.equal(typed.checkedIn, 3);
	// The buyer sees it on their ticket.
	assert.ok((await get<{ checked_in_at: string | null }>('SELECT checked_in_at FROM ticket_items WHERE id = ?', lawn.id))!.checked_in_at);
	const log = await scanLog(scanner, eventId);
	assert.equal(log.checkedIn, 3);
	assert.ok(log.scans.length >= 5);
	assert.equal(log.scans.find((s) => s.result === 'already_used' && s.gate === 'South gate')!.by, 'Pat Morgan', 'the log says who scanned');

	// A mistake can be undone, and the ticket scans in again.
	await undoCheckIn(scanner, eventId, a.id);
	assert.equal((await scanTicket(scanner, eventId, { code: a.qr })).result, 'admitted');
});

test('an NFC tag or phone carrying the code checks the ticket in, even inside a URI or text', async () => {
	const order = await buy(code, 0, 3);
	const [a, b, c] = order.items;
	// A phone tapped over HCE sends the code itself; a wristband may hold it in a URI or a text record.
	assert.equal((await scanTicket(scanner, eventId, { code: `https://somossports.com/t?c=${a.qr}` })).result, 'admitted');
	assert.equal((await scanTicket(scanner, eventId, { code: `Somos Sports ticket ${b.qr}\n` })).result, 'admitted');
	assert.equal((await scanTicket(scanner, eventId, { code: `somos:${c.qr}` })).result, 'admitted');
	assert.equal((await scanTicket(scanner, eventId, { code: `https://somossports.com/t?c=${a.qr}` })).result, 'already_used', 'the same rules apply however it arrives');
	// Something that only contains part of a code isn't one.
	assert.equal((await scanTicket(scanner, eventId, { code: `x${a.qr}` })).result, 'not_found');
	assert.equal((await scanTicket(scanner, eventId, { code: `${a.qr}x` })).result, 'not_found');
});

test('refused scans say why', async () => {
	const order = await buy(code, 2, 0);
	const [a, b] = order.items;
	// Not a ticket at all, or a made-up code.
	const junk = await scanTicket(scanner, eventId, { code: 'https://example.com/free-entry' });
	assert.equal(junk.result, 'not_found');
	assert.equal(junk.ticket, null);
	assert.equal((await scanTicket(scanner, eventId, { code: 'TL1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })).result, 'not_found');
	assert.equal((await scanTicket(scanner, eventId, { code: 'ZZZZZZZZ' })).result, 'not_found');
	// A code that was replaced by a newer one.
	await reissueTicket(a.id);
	const old = await scanTicket(scanner, eventId, { code: a.qr });
	assert.equal(old.result, 'not_found');
	assert.match(old.message, /replaced/);
	// Refunded.
	await run("UPDATE ticket_items SET status = 'refunded' WHERE id = ?", b.id);
	const refunded = await scanTicket(scanner, eventId, { code: b.qr });
	assert.equal(refunded.result, 'void');
	assert.equal(refunded.checkedIn, (await scanLog(scanner, eventId)).checkedIn);

	// A ticket for another of this organization's events names it; another organization's doesn't.
	const org = await orgId();
	const cup = await sideEvent(admin, org, 'Fall Cup');
	const cupTicket = (await buy(cup.code, 0, 1)).items[0];
	const wrong = await scanTicket(scanner, eventId, { code: cupTicket.qr });
	assert.equal(wrong.result, 'wrong_event');
	assert.match(wrong.message, /Fall Cup/);
	assert.equal((await scanLog(admin, cup.id)).checkedIn, 0, 'scanning at the wrong gate does not check it in');
	const dana = await as('coach.dana');
	const other = await createOrg(dana, { name: 'Belmont Youth Sports', city: 'Belmont' });
	const theirs = await sideEvent(dana, other.id, 'Belmont Classic');
	const theirTicket = (await buy(theirs.code, 0, 1)).items[0];
	const elsewhere = await scanTicket(scanner, eventId, { code: theirTicket.qr });
	assert.equal(elsewhere.result, 'wrong_event');
	assert.doesNotMatch(elsewhere.message, /Belmont/);
	assert.equal(elsewhere.ticket, null, 'nothing about another organization’s buyer');

	// Only this organization's ticket staff can scan.
	await assert.rejects(scanTicket(dana, eventId, { code: cupTicket.qr }), ApiError);
	await assert.rejects(scanTicket(await as('marco'), eventId, { code: cupTicket.qr }), ApiError);
	await assert.rejects(scanTicket(scanner, eventId, { code: '' }), ApiError);

	// A cancelled event lets no one in.
	await updateTicketEvent(admin, cup.id, { status: 'cancelled' });
	assert.equal((await scanTicket(scanner, cup.id, { code: cupTicket.qr })).result, 'event_cancelled');
});

test('ticket events you can scan today show on your Today, beside your own games', async () => {
	const { today } = await import('../src/lib/server/today.ts');
	const org = await orgId();
	const venue = await createVenue(admin, org, { name: 'Tonight Field' });
	const v = await createSection(admin, venue.id, { name: 'Lawn', kind: 'ga', capacity: 50, points: square });
	const startsAt = new Date(Date.now() + 2 * 3600_000).toISOString();
	const e = await createTicketEvent(admin, org, { venueId: venue.id, title: 'Tonight Under the Lights', startsAt });
	await setPricing(admin, e.id, { tiers: [{ key: 'ga', name: 'GA', priceCents: 500 }], sections: { [v.sections[0].id]: 'ga' } });
	await updateTicketEvent(admin, e.id, { status: 'on_sale' });
	await buy(e.code, 0, 3);

	const day = { from: new Date(Date.now() - 3600_000).toISOString(), to: new Date(Date.now() + 20 * 3600_000).toISOString() };
	const mine = await today(scanner, day);
	const tonight = mine.scanEvents.find((s) => s.id === e.id);
	assert.ok(tonight, 'the scanner sees tonight’s event');
	assert.equal(tonight!.sold, 3);
	assert.equal(tonight!.checkedIn, 0);
	assert.ok(!mine.scanEvents.some((s) => s.id === eventId), 'not the showcase, which is days away');
	assert.deepEqual((await today(await as('coach.dana'), day)).scanEvents, [], 'not for people who can’t scan');
});
