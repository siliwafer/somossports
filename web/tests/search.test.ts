import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createEvent, searchEvents } from '../src/lib/server/events.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('schedule search finds events by place, kid, kind and opponent, upcoming then past', async () => {
	const ana = await as('ana');
	const harbor = await searchEvents(ana, 'harbor');
	assert.ok(harbor.upcoming.length > 0, 'events at Harbor Middle School');
	assert.ok(harbor.upcoming.every((e) => /harbor/i.test([e.locationName, e.address, e.teamName, e.displayTitle, e.opponent, e.notes].join(' '))));
	const starts = harbor.upcoming.map((e) => e.startsAt);
	assert.deepEqual(starts, [...starts].sort(), 'soonest first');

	// Every word has to match, in any order, ignoring case and accents.
	const leoPractice = await searchEvents(ana, 'PRACTICE leo');
	assert.ok(leoPractice.upcoming.length > 0);
	assert.ok(leoPractice.upcoming.every((e) => e.type === 'practice' && e.players.some((p) => p.firstName === 'Leo')));
	assert.deepEqual((await searchEvents(ana, 'leo zzzqqq')).upcoming, []);

	// Past events come back too, latest first.
	const staff = await as('coach.dana');
	const team = (await get<{ team_id: string }>("SELECT team_id FROM team_staff ts JOIN users u ON u.id = ts.user_id WHERE u.email = 'coach.dana@demo.somossports.com' LIMIT 1"))!.team_id;
	for (const [d, opp] of [[-20, 'Ríverside Owls'], [-5, 'Riverside Owls'], [6, 'Riverside Owls']] as const)
		await createEvent(staff, team, { type: 'game', opponent: opp, homeAway: 'home', startsAt: inDays(d), endsAt: new Date(Date.parse(inDays(d)) + 3600_000).toISOString() });
	const owls = await searchEvents(staff, 'riverside owls');
	assert.equal(owls.upcoming.length, 1);
	assert.equal(owls.past.length, 2, 'the accent doesn’t matter');
	assert.ok(owls.past[0].startsAt > owls.past[1].startsAt, 'latest past game first');

	// Only your own schedule.
	assert.deepEqual(await searchEvents(await as('leo'), 'riverside owls'), { upcoming: [], past: [] });
	await assert.rejects(searchEvents(ana, '   '), ApiError);
	await assert.rejects(searchEvents(ana, 'x'.repeat(101)), ApiError);
});
