import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createEvent, eventDetail, sendRsvpReminders, offerRide } from '../src/lib/server/events.ts';
import { placeRef } from '../src/lib/server/refs.ts';
import { rotateInvite, acceptInvite, getTeam } from '../src/lib/server/teams.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('a ref sees the game but not who’s coming or the carpools', async () => {
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const ev = await createEvent(dana, thunder, { type: 'game', opponent: 'Eagles', startsAt: inHours(50), endsAt: inHours(51.5) });
	const ref = await as('ref.marcus');
	await placeRef(dana, { eventId: ev.id, refUserId: ref.id, mode: 'assign' });
	const seen = await eventDetail(ref, ev.id);
	assert.equal(seen.rsvps.length, 0);
	assert.equal(seen.rides.length, 0);
	await assert.rejects(offerRide(ref, ev.id, { direction: 'to', seats: 3 }), ApiError);
	assert.ok((await eventDetail(dana, ev.id)).rsvps.length > 0, 'the coach still sees them');
});

test('families who haven’t answered get one reminder a day ahead', async () => {
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const ev = await createEvent(dana, thunder, { type: 'practice', startsAt: inHours(24), endsAt: inHours(25.5) });
	const sent = await sendRsvpReminders();
	assert.ok(sent > 0);
	const ana = await as('ana');
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND kind = 'rsvp_reminder' AND event_id = ?", ana.id, ev.id));
	const again = await all('SELECT 1 FROM rsvp_reminders WHERE event_id = ?', ev.id);
	await sendRsvpReminders();
	assert.equal((await all('SELECT 1 FROM rsvp_reminders WHERE event_id = ?', ev.id)).length, again.length, 'only once');
});

test('a coach can invite a team manager, not only coaches', async () => {
	const dana = await as('coach.dana');
	const sparks = await teamId('Bayside Sparks U9G');
	const t = await rotateInvite(dana, sparks, 'staff', 'manager');
	assert.equal(t.staffInviteRole, 'manager');
	const wei = await as('wei');
	await acceptInvite(wei, t.staffInviteCode!);
	assert.equal((await getTeam(dana, sparks)).staff.find((s) => s.userId === wei.id)?.role, 'manager');
});
