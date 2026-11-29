import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { all, get, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { addOrgRole } from '../src/lib/server/orgs.ts';
import { onSaleEvents, ticketEventDetail } from '../src/lib/server/tickets.ts';
import { createSupplyRequest, listSupplyRequests, opsSupplyRequests, updateSupplyRequest } from '../src/lib/server/supplies.ts';
import { outbox } from '../src/lib/server/email.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);
let eventId: string;

const good = () => ({
	kind: 'wristband',
	material: 'silicone',
	nfc: true,
	quantity: 400,
	needBy: inDays(10),
	design: 'Navy with white logo, "Spring Showcase 2027"',
	shipName: 'San Mateo Parks & Rec',
	shipAddress: '330 W 20th Ave, San Mateo, CA 94403',
	contactName: 'Rita Admin',
	contactEmail: 'Rita@Example.com',
	contactPhone: '650-555-0100',
	billing: 'payout'
});

before(async () => {
	await seed(':memory:');
	eventId = (await onSaleEvents('Spring Showcase'))[0].id;
});
after(async () => {
	delete process.env.OPS_EMAILS;
	await closeDb();
});

test('ticket staff ask for wristbands; staff are emailed with the event’s details', async () => {
	process.env.OPS_EMAILS = 'ops@demo.somossports.com';
	const admin = await as('rec.admin');
	const before = outbox.length;
	const r = await createSupplyRequest(admin, eventId, good(), 'https://somossports.test');
	assert.equal(r.status, 'submitted');
	assert.equal(r.contactEmail, 'rita@example.com');
	assert.equal(r.nfc, true);
	const mail = outbox.slice(before).find((m) => m.to === 'ops@demo.somossports.com')!;
	assert.ok(mail, 'ops are emailed');
	assert.match(mail.subject, /400 wristbands for Spring Showcase/);
	assert.match(mail.text, /Tickets sold: \d+/);
	assert.match(mail.text, /take it out of ticket payouts/);
	assert.match(mail.text, /https:\/\/somossports\.test\/ops\/supplies/);
	assert.equal(mail.replyTo, 'rita@example.com');
	const snap = JSON.parse((await get<{ event_snapshot: string }>('SELECT event_snapshot FROM supply_requests WHERE id = ?', r.id))!.event_snapshot);
	assert.match(snap.title, /^Spring Showcase/);
	assert.ok(snap.venueName);
	// It shows on the event's page, and in its list.
	assert.equal((await ticketEventDetail(admin, eventId)).supplyRequests[0].id, r.id);
	assert.equal((await listSupplyRequests(admin, eventId)).length, 1);
});

test('every field but notes is required, and checked', async () => {
	const admin = await as('rec.admin');
	for (const [field, value] of [
		['kind', 'balloons'],
		['material', 'gold'],
		['quantity', 0],
		['quantity', 2.5],
		['needBy', '2020-01-01'],
		['needBy', 'soon'],
		['design', ' '],
		['shipName', ''],
		['shipAddress', ''],
		['contactName', ''],
		['contactEmail', 'not-an-email'],
		['contactPhone', ''],
		['billing', 'cash']
	] as const)
		await assert.rejects(createSupplyRequest(admin, eventId, { ...good(), [field]: value }, ''), ApiError, `${field}=${value}`);
	// Not sure of the material: staff suggest one.
	const r = await createSupplyRequest(admin, eventId, { ...good(), kind: 'badge', material: undefined, nfc: false, billing: 'invoice', notes: 'Staff and volunteers' }, '');
	assert.equal(r.material, 'not_sure');
	assert.equal(r.billing, 'invoice');
});

test('only admins and ticketing staff can ask; scanners and other people can’t', async () => {
	const admin = await as('rec.admin');
	const org = (await get<{ org_id: string }>('SELECT org_id FROM ticket_events WHERE id = ?', eventId))!.org_id;
	await addOrgRole(admin, org, 'ana@demo.somossports.com', 'scanner');
	await assert.rejects(createSupplyRequest(await as('ana'), eventId, good(), ''), ApiError);
	await assert.rejects(listSupplyRequests(await as('ana'), eventId), ApiError);
	assert.deepEqual((await ticketEventDetail(await as('ana'), eventId)).supplyRequests, [], 'scanners don’t see them');
	await assert.rejects(createSupplyRequest(await as('coach.dana'), eventId, good(), ''), ApiError);
});

test('staff quote and order it; whoever asked is notified', async () => {
	const admin = await as('rec.admin');
	await assert.rejects(opsSupplyRequests(admin), ApiError, 'not staff');
	const ops = await as('ops');
	const open = await opsSupplyRequests(ops, 'open');
	assert.ok(open.length >= 2);
	assert.equal(open[0].orgName, 'San Mateo Parks & Rec');
	assert.match(open[0].event.title, /^Spring Showcase/);
	const r = open[0];
	const quoted = await updateSupplyRequest(ops, r.id, { status: 'quoted', staffNote: '$1.10 each, ships in 8 days' });
	assert.equal(quoted.status, 'quoted');
	assert.equal(quoted.staffNote, '$1.10 each, ships in 8 days');
	const n = await all<{ title: string; body: string; path: string }>("SELECT title, body, path FROM notifications WHERE user_id = ? AND kind = 'supply_request'", admin.id);
	assert.equal(n.length, 1);
	assert.match(n[0].title, /for your event: Quoted/);
	assert.equal(n[0].path, `/ticket-events/${eventId}`);
	await assert.rejects(updateSupplyRequest(ops, r.id, { status: 'lost' }), ApiError);
	await updateSupplyRequest(ops, r.id, { status: 'done' });
	assert.ok(!(await opsSupplyRequests(ops, 'open')).some((x) => x.id === r.id), 'delivered ones leave the open list');
	assert.ok((await opsSupplyRequests(ops)).some((x) => x.id === r.id));
});
