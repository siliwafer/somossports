import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail, checkCredentials, createSession, userForToken } from '../src/lib/server/auth.ts';
import { ApiError } from '../src/lib/server/errors.ts';
import { summarize, labelFor, readAudit } from '../src/lib/server/audit.ts';
import { staffRole, requireStaff } from '../src/lib/server/staff.ts';
import {
	search, accountDetail, changeEmail, movePlayer, moveRole, refundPayment, setStaff, listStaff, opsHome, payeeDetail, trustQueue, deleteAccountForUser, consentQueue
} from '../src/lib/server/ops.ts';
import { fileReport, moderationQueue, closeReport, suspendUser, unsuspendUser, banUser, unbanUser, removeContent, setTrust, warnUser } from '../src/lib/server/moderation.ts';
import { applyDispute, listDisputes } from '../src/lib/server/disputes.ts';
import { createTeamCharge, startCheckout } from '../src/lib/server/payments.ts';
import { sendMessage, listChannels, reportMessage } from '../src/lib/server/chat.ts';
import { createTeam } from '../src/lib/server/teams.ts';
import { venueSummaries, allVenues, createVenue, createSection, setSeats, duplicateSection, copyLayout, parseSeatCsv, importSeatCsv, venueDetail } from '../src/lib/server/venues.ts';
import { outbox, sendEmail } from '../src/lib/server/email.ts';
import { DEMO_PASSWORD } from '../scripts/seed.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const ORIGIN = 'http://localhost';
const thunderId = async () => (await get<{ id: string }>("SELECT id FROM teams WHERE name = 'Bayside Thunder U12G'"))!.id;

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('staff roles: everyone else gets 404, and each role only does its part', async () => {
	const ana = await as('ana');
	const ops = await as('ops');
	const support = await as('support');
	assert.equal(staffRole(ana), null);
	assert.equal(staffRole(ops), 'admin');
	assert.equal(staffRole(support), 'support');
	await assert.rejects(search(ana, 'rivera'), (e: ApiError) => e.status === 404);
	assert.ok((await search(support, 'rivera')).some((h) => h.kind === 'user' && h.title === 'Ana Rivera'));
	assert.throws(() => requireStaff(support, 'money'), (e: ApiError) => e.status === 403);
	assert.throws(() => requireStaff(support, 'moderate'), (e: ApiError) => e.status === 403);
	await assert.rejects(setStaff(support, { email: 'wei@demo.somossports.com', role: 'admin' }), (e: ApiError) => e.status === 403);
	// OPS_EMAILS still lets someone in, as an admin.
	process.env.OPS_EMAILS = 'wei@demo.somossports.com';
	assert.equal(staffRole(await as('wei')), 'admin');
	delete process.env.OPS_EMAILS;
	const list = await setStaff(ops, { email: 'grace@demo.somossports.com', role: 'moderator' });
	assert.ok(list.staff.some((s) => s.email === 'grace@demo.somossports.com' && s.role === 'moderator'));
	assert.equal(staffRole(await as('grace')), 'moderator');
	await setStaff(ops, { email: 'grace@demo.somossports.com', role: null });
	assert.equal(staffRole(await as('grace')), null);
	assert.ok((await listStaff(ops)).staff.length >= 2);
	assert.ok((await readAudit({ staffOnly: true })).some((r) => r.action === 'ops.staff'));
});

test('the audit log keeps what changed, never secrets or message text', () => {
	const s = summarize({ email: 'a@b.co', password: 'hunter22', token: 'x', body: 'private words', image: 'data:...', playerIds: ['a', 'b'], amountCents: 500 })!;
	assert.equal(s.email, 'a@b.co');
	assert.equal(s.password, '[hidden]');
	assert.equal(s.token, '[hidden]');
	assert.equal(s.image, '[hidden]');
	assert.equal(s.body, '[13 characters]');
	assert.equal(s.playerIds, '[2 items]');
	assert.equal(s.amountCents, 500);
	assert.equal(labelFor('POST /api/v1/auth/login', 401), 'Signed in (failed: 401)');
	assert.equal(labelFor('ops.ban', null), 'Staff banned the account');
});

test('account lookup shows family, roles, money and history', async () => {
	const ops = await as('ops');
	const ana = await as('ana');
	const a = await accountDetail(ops, ana.id);
	assert.equal(a.email, 'ana@demo.somossports.com');
	assert.ok(a.household!.players.some((p) => p.name.startsWith('Mia')));
	assert.ok(a.household!.guardians.some((g) => g.name === 'Marco Rivera'));
	assert.ok((await readAudit({ userId: ana.id })).length > 0, 'seeded history shows');
	const home = await opsHome(ops);
	assert.ok(home.queues.reports >= 1);
});

test('reports: anyone can report; staff see them with context and close them', async () => {
	const ana = await as('ana');
	const ops = await as('ops');
	const dana = await as('coach.dana');
	await assert.rejects(fileReport(ana, { targetKind: 'user', targetId: ana.id, reason: 'x' }), ApiError, 'not yourself');
	await assert.rejects(fileReport(ana, { targetKind: 'user', targetId: dana.id, reason: '' }), ApiError, 'needs a reason');
	const before = outbox.length;
	const r = await fileReport(ana, { targetKind: 'user', targetId: dana.id, category: 'child_safety', reason: 'Asked my kid to DM them privately.' });
	assert.ok(outbox.length > before, 'child safety emails staff at once');
	const again = await fileReport(ana, { targetKind: 'user', targetId: dana.id, category: 'child_safety', reason: 'More detail.' });
	assert.equal(again.id, r.id, 'one open report per person per thing');
	const q = await moderationQueue(ops);
	assert.equal(q[0].category === 'child_safety' || q[0].category === 'fraud', true, 'urgent ones first');
	const mine = q.find((x) => x.id === r.id)!;
	assert.equal(mine.subjectId, dana.id);
	assert.equal(mine.reason, 'More detail.');
	await assert.rejects(closeReport(await as('support'), r.id, { outcome: 'dismissed' }), (e: ApiError) => e.status === 403, 'support can’t close');
	await closeReport(ops, r.id, { outcome: 'actioned', note: 'Spoke to the club' });
	assert.ok(!(await moderationQueue(ops)).some((x) => x.id === r.id));
	assert.ok((await moderationQueue(ops, 'closed')).some((x) => x.id === r.id && x.resolution === 'actioned: Spoke to the club'));
	// Message reports carry a category and show the conversation around them.
	const ch = (await listChannels(ana)).find((c) => c.kind !== 'direct' && c.kind !== 'announcements')!;
	const m = await sendMessage(dana, ch.id, 'Not ok');
	await reportMessage(ana, m.id, 'Rude', 'abuse');
	const item = (await moderationQueue(ops)).find((x) => x.targetId === m.id)!;
	assert.equal(item.category, 'abuse');
	assert.ok(item.context!.some((c) => c.reported && c.body === 'Not ok'));
	await removeContent(ops, { kind: 'message', id: m.id });
	assert.ok((await get<{ deleted_at: string | null }>('SELECT deleted_at FROM messages WHERE id = ?', m.id))!.deleted_at);
	// Ticket events can be reported by their sale code.
	const ev = await get<{ id: string; code: string }>('SELECT id, code FROM ticket_events LIMIT 1');
	if (ev) assert.ok((await fileReport(ana, { targetKind: 'ticket_event', targetId: ev.code, category: 'fraud', reason: 'Fake' })).id);
});

test('suspended: no chat, no joining or creating teams; paying what is owed still works', async () => {
	const ops = await as('ops');
	const dana = await as('coach.dana');
	let ana = await as('ana');
	const ch = (await listChannels(ana)).find((c) => c.kind !== 'direct' && c.kind !== 'announcements')!;
	const charge = await createTeamCharge(dana, await thunderId(), { kind: 'dues', title: 'Suspension test dues', amountCents: 2500 });
	await assert.rejects(suspendUser(ops, ana.id, { days: 0, reason: 'x' }), ApiError);
	await suspendUser(ops, ana.id, { days: 3, reason: 'Abusive messages' });
	ana = await as('ana');
	assert.ok(ana.suspendedUntil);
	await assert.rejects(sendMessage(ana, ch.id, 'hello'), /suspended/);
	await assert.rejects(createTeam(ana, { name: 'Nope', sport: 'soccer', season: 'Fall' }), /suspended/);
	const line = charge.lines.find((l) => l.householdId === ana.householdId)!;
	await startCheckout(ana, line.id, ORIGIN);
	assert.equal((await get<{ status: string }>('SELECT status FROM payments WHERE id = ?', line.id))!.status, 'paid');
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND title = 'Your account is suspended'", ana.id));
	await unsuspendUser(ops, ana.id);
	ana = await as('ana');
	assert.ok(await sendMessage(ana, ch.id, 'back'));
	await warnUser(ops, ana.id, { message: 'Please keep it kind.' });
});

test('banned: signed out everywhere and cannot sign back in', async () => {
	const ops = await as('ops');
	const wei = await as('wei');
	const token = await createSession(wei.id, 'web');
	assert.ok(await userForToken(token));
	await banUser(ops, wei.id, { reason: 'Fraud' });
	assert.equal(await userForToken(token), null);
	assert.equal(await checkCredentials('wei@demo.somossports.com', DEMO_PASSWORD), null);
	await unbanUser(ops, wei.id);
	assert.ok(await checkCredentials('wei@demo.somossports.com', DEMO_PASSWORD));
});

test('frozen: nobody can start paying them and payouts are held', async () => {
	const ops = await as('ops');
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const team = await thunderId();
	const charge = await createTeamCharge(dana, team, { kind: 'dues', title: 'Frozen dues', amountCents: 4000 });
	await setTrust(ops, { kind: 'team', id: team, trust: 'frozen', note: 'Fraud review' });
	const line = charge.lines.find((l) => l.householdId === ana.householdId)!;
	await assert.rejects(startCheckout(ana, line.id, ORIGIN), /paused/);
	assert.ok((await trustQueue(ops)).some((r) => r.id === team && r.trust === 'frozen'));
	await setTrust(ops, { kind: 'team', id: team, trust: 'normal' });
	await startCheckout(ana, line.id, ORIGIN);
	await assert.rejects(setTrust(await as('support'), { kind: 'team', id: team, trust: 'frozen' }), (e: ApiError) => e.status === 403);
	const d = await payeeDetail(ops, 'team', team);
	assert.ok(d.activity.some((r) => r.action === 'ops.trust'));
});

test('finance refunds a payment from the account page; support cannot', async () => {
	const ops = await as('ops');
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const charge = await createTeamCharge(dana, await thunderId(), { kind: 'dues', title: 'Ops refund dues', amountCents: 3000 });
	const line = charge.lines.find((l) => l.householdId === ana.householdId)!;
	await startCheckout(ana, line.id, ORIGIN);
	await assert.rejects(refundPayment(await as('support'), line.id), (e: ApiError) => e.status === 403);
	await refundPayment(ops, line.id);
	assert.equal((await get<{ status: string }>('SELECT status FROM payments WHERE id = ?', line.id))!.status, 'refunded');
	assert.ok((await readAudit({ userId: ana.id })).some((r) => r.action === 'ops.refund'), 'shows on the family’s history');
});

test('account fixes: change an email, move a player to the right family, move a coaching role', async () => {
	const ops = await as('ops');
	const support = await as('support');
	const grace = await as('grace');
	await assert.rejects(changeEmail(support, grace.id, 'ana@demo.somossports.com', ORIGIN), /already belongs/);
	await changeEmail(support, grace.id, 'grace.new@example.com', ORIGIN);
	const g = (await loadUser(grace.id))!;
	assert.equal(g.email, 'grace.new@example.com');
	assert.equal(g.emailVerified, false);
	assert.ok(outbox.some((e) => e.to === 'grace.new@example.com'), 'the new address is asked to confirm');
	await changeEmail(ops, grace.id, 'grace@demo.somossports.com', ORIGIN);

	// A kid landed in the wrong family: move them (with their roster spot) to Wei's.
	const ana = await as('ana');
	const wei = await as('wei');
	const mia = (await get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Mia' AND household_id = ?", ana.householdId))!;
	const teams = await all<{ team_id: string }>('SELECT team_id FROM roster WHERE player_id = ?', mia.id);
	await movePlayer(support, mia.id, { toEmail: 'wei@demo.somossports.com' });
	assert.equal((await get<{ household_id: string }>('SELECT household_id FROM players WHERE id = ?', mia.id))!.household_id, wei.householdId);
	assert.equal((await all('SELECT team_id FROM roster WHERE player_id = ?', mia.id)).length, teams.length, 'roster spots go with them');
	await movePlayer(support, mia.id, { toUserId: ana.id });

	const dana = await as('coach.dana');
	const team = await thunderId();
	await moveRole(support, { fromUserId: dana.id, toEmail: 'grace@demo.somossports.com', scope: 'team', scopeId: team });
	assert.ok(await get('SELECT 1 FROM team_staff WHERE team_id = ? AND user_id = ?', team, grace.id));
	assert.ok(!(await get('SELECT 1 FROM team_staff WHERE team_id = ? AND user_id = ?', team, dana.id)));
	await moveRole(support, { fromUserId: grace.id, toUserId: dana.id, scope: 'team', scopeId: team });
});

test('disputes from Stripe are recorded, tied to the payee, and put it on watch', async () => {
	const ops = await as('ops');
	const team = await thunderId();
	await run("INSERT INTO payout_transfers (id, source_kind, source_id, payee_kind, payee_id, title, amount_cents, stripe_charge_id, created_at) VALUES ('ptr_dispute', 'payment', 'pay_x', 'team', ?, 'Dues', 5000, 'ch_dispute_1', ?)", team, new Date().toISOString());
	await applyDispute({ id: 'dp_test_1', charge: 'ch_dispute_1', amount: 5000, reason: 'fraudulent', status: 'needs_response', evidence_details: { due_by: Math.floor(Date.now() / 1000) + 86400 } });
	await applyDispute({ id: 'dp_test_1', charge: 'ch_dispute_1', amount: 5000, status: 'under_review' });
	const d = (await listDisputes(ops)).find((x) => x.id === 'dp_test_1')!;
	assert.equal(d.status, 'under_review');
	assert.equal(d.payeeId, team);
	assert.equal((await get<{ trust: string }>('SELECT trust FROM teams WHERE id = ?', team))!.trust, 'watch');
	await assert.rejects(listDisputes(await as('support')), (e: ApiError) => e.status === 403);
	await run("UPDATE teams SET trust = 'normal' WHERE id = ?", team);
});

test('staff build any venue’s chart: duplicate a section, paste seats, copy a layout', async () => {
	const support = await as('support');
	const org = (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;
	assert.ok((await allVenues(support)).length >= 1);
	let v = await createVenue(support, org, { name: 'Staff Built Arena' });
	v = await createSection(support, v.id, { name: '101', kind: 'reserved', points: [[0.1, 0.1], [0.3, 0.1], [0.3, 0.3], [0.1, 0.3]] });
	const sec = v.sections[0];
	assert.deepEqual(parseSeatCsv('row,seat,x,y\nA,1,0.15,0.15\nA,2,0.2,0.15,yes', { width: null, height: null }).map((s) => [s.row, s.seat, s.accessible]), [['A', '1', false], ['A', '2', true]]);
	assert.throws(() => parseSeatCsv('A,1,150,40', { width: null, height: null }), ApiError, 'pixels need the image');
	assert.equal(parseSeatCsv('A,1,150,40', { width: 1000, height: 400 })[0].x, 0.15);
	v = await importSeatCsv(support, sec.id, { csv: 'A,1,0.15,0.15\nA,2,0.2,0.15' });
	v = await importSeatCsv(support, sec.id, { csv: 'B,1,0.15,0.2' });
	assert.equal(v.sections[0].seats.length, 3, 'adds to what is there');
	v = await duplicateSection(support, sec.id, { dx: 0.4 });
	const copy = v.sections.find((s) => s.name === '101 copy')!;
	assert.equal(copy.seats.length, 3);
	assert.ok(Math.abs(copy.seats[0].x - (v.sections[0].seats[0].x + 0.4)) < 1e-4);
	const empty = await createVenue(support, org, { name: 'Twin Arena' });
	const twin = await copyLayout(support, empty.id, v.id);
	assert.equal(twin.sections.length, 2);
	assert.equal(twin.capacity, 6);
	await assert.rejects(copyLayout(support, empty.id, v.id), /already has sections/);
	// Org staff can use the same tools on their own venues; strangers can't.
	await assert.rejects(duplicateSection(await as('ana'), sec.id, {}), ApiError);
	assert.ok((await venueDetail(await as('rec.admin'), twin.id)).canManage);
	assert.ok((await venueSummaries(org)).some((x) => x.name === 'Twin Arena'));
	await setSeats(support, sec.id, []);
});

test('every email is logged; admins delete an account on request', async () => {
	const ops = await as('ops');
	await sendEmail({ to: 'someone@example.com', subject: 'Logged subject', text: 'x', html: '' });
	assert.ok(await get("SELECT 1 FROM email_log WHERE to_email = 'someone@example.com' AND subject = 'Logged subject' AND status = 'logged'"));
	assert.ok(Array.isArray(await consentQueue(ops)));
	const ngozi = await as('ngozi');
	await assert.rejects(deleteAccountForUser(await as('support'), ngozi.id, ngozi.email), (e: ApiError) => e.status === 403);
	await assert.rejects(deleteAccountForUser(ops, ngozi.id, 'wrong@example.com'), /Type their email/);
	await deleteAccountForUser(ops, ngozi.id, ngozi.email);
	assert.equal(await loadUser(ngozi.id), null);
	assert.ok((await readAudit({ staffOnly: true })).some((r) => r.action === 'ops.delete_account' && r.subjectId === ngozi.id), 'the record outlives the account');
});

test('staff see every live stream and can end one, keeping or throwing away the recording', async () => {
	const { opsStreams, terminateStream } = await import('../src/lib/server/streams.ts');
	const ops = await as('ops');
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const ev = (await get<{ id: string }>('SELECT id FROM events WHERE team_id = ? LIMIT 1', await thunderId()))!;
	const ts = new Date().toISOString();
	for (const sid of ['str_ops_a', 'str_ops_b'])
		await run("INSERT INTO streams (id, event_id, started_by, provider, provider_ref, status, started_at, created_at) VALUES (?, ?, ?, 'none', ?, 'live', ?, ?)", sid, ev.id, ana.id, sid, ts, ts);
	const { live } = await opsStreams(await as('support'));
	assert.ok(['str_ops_a', 'str_ops_b'].every((id) => live.some((s) => s.id === id && s.startedById === ana.id)));
	await assert.rejects(opsStreams(dana), (e: ApiError) => e.status === 404);
	await assert.rejects(terminateStream(await as('support'), 'str_ops_a', { reason: 'x' }), (e: ApiError) => e.status === 403);
	await assert.rejects(terminateStream(ops, 'str_ops_a', { reason: '' }), /Say why/);
	await terminateStream(ops, 'str_ops_a', { reason: 'Filming the locker room' , discard: true });
	await terminateStream(ops, 'str_ops_b', { reason: 'Wrong game' });
	assert.equal((await get<{ status: string }>("SELECT status FROM streams WHERE id = 'str_ops_a'"))!.status, 'failed');
	assert.equal((await get<{ status: string }>("SELECT status FROM streams WHERE id = 'str_ops_b'"))!.status, 'processing');
	await assert.rejects(terminateStream(ops, 'str_ops_b', { reason: 'again' }), /already ended/);
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND title = 'Somos Sports ended a live stream'", ana.id));
	assert.ok((await readAudit({ userId: ana.id })).some((r) => r.action === 'ops.stream_end'));
	const after = await opsStreams(ops);
	assert.ok(!after.live.some((s) => s.id === 'str_ops_a') && after.recent.some((s) => s.id === 'str_ops_a'));
});

test('people report a livestream; coaches hear about it and staff end it from the queue', async () => {
	const { terminateStream } = await import('../src/lib/server/streams.ts');
	const ops = await as('ops');
	const ana = await as('ana');
	const dana = await as('coach.dana');
	const marco = await as('marco');
	const ev = (await get<{ id: string }>('SELECT id FROM events WHERE team_id = ? LIMIT 1', await thunderId()))!;
	const ts = new Date().toISOString();
	await run("INSERT INTO streams (id, event_id, started_by, provider, provider_ref, status, started_at, created_at) VALUES ('str_rep', ?, ?, 'none', 'str_rep', 'live', ?, ?)", ev.id, marco.id, ts, ts);
	const r = await fileReport(ana, { targetKind: 'stream', targetId: 'str_rep', category: 'child_safety', reason: 'Camera is pointed at the changing area' });
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND title = 'A game video was reported'", dana.id), 'the coach hears');
	assert.ok(!(await get("SELECT 1 FROM notifications WHERE user_id = ? AND title = 'A game video was reported'", marco.id)), 'never the person streaming');
	const item = (await moderationQueue(ops)).find((x) => x.id === r.id)!;
	assert.equal(item.subjectId, marco.id);
	assert.equal(item.liveNow, true);
	assert.match(item.targetLabel, /^Live stream/);
	await terminateStream(ops, 'str_rep', { reason: 'Reported for child safety', discard: true });
	assert.equal((await moderationQueue(ops)).find((x) => x.id === r.id)!.liveNow, false);
	await assert.rejects(fileReport(ana, { targetKind: 'stream', targetId: 'str_nope', reason: 'x' }), /no longer here/);
});
