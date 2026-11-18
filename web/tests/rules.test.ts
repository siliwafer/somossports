import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run } from '../src/lib/server/db.ts';
import { toSessionUser } from '../src/lib/server/auth.ts';
import { listEvents, setRsvp, displayTitle } from '../src/lib/server/events.ts';
import { createDirect, sendMessage, listChannels, contacts } from '../src/lib/server/chat.ts';
import { createFeed, renderFeed } from '../src/lib/server/calendar.ts';
import { addPlayer, createPlayerLogin } from '../src/lib/server/households.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = (email: string) =>
	toSessionUser(get<any>('SELECT id, email, name, household_id, player_id FROM users WHERE email = ?', `${email}@demo.teamledger.app`)!);

before(() => seed(':memory:'));

test('event title follows the proposal format', () => {
	const t = displayTitle({ type: 'game', title: null, opponent: 'Eagles', home_away: 'away', sport: 'soccer', team_name: 'X', status: 'scheduled' }, ['Mia']);
	assert.equal(t, 'Mia – Soccer vs. Eagles (Away)');
	assert.equal(
		displayTitle({ type: 'practice', title: null, opponent: null, home_away: null, sport: 'soccer', team_name: 'X', status: 'cancelled' }, ['Mia', 'Ava']),
		'CANCELLED: Mia & Ava – Soccer practice'
	);
});

test('family calendar merges every kid and flags overlaps', () => {
	const ana = as('ana');
	const events = listEvents(ana, { scope: 'household' });
	const kids = new Set(events.flatMap((e) => e.players.map((p) => p.firstName)));
	assert.deepEqual([...kids].sort(), ['Leo', 'Mia', 'Sofia']);
	const conflicted = events.filter((e) => e.conflicts.length);
	assert.ok(conflicted.length >= 2, 'Mia and Sofia Saturday games should overlap');
	assert.ok(conflicted.some((e) => e.displayTitle.startsWith('Sofia')));
});

test('both guardians see the same household, each with their own login', () => {
	const ana = as('ana');
	const marco = as('marco');
	assert.equal(ana.householdId, marco.householdId);
	assert.equal(listEvents(ana, { scope: 'household' }).length, listEvents(marco, { scope: 'household' }).length);
});

test('a coach messaging a teen copies every guardian', () => {
	const sam = as('coach.sam');
	const leo = as('leo');
	const dm = createDirect(sam, [leo.id]);
	const names = dm.members!.map((m) => `${m.name}:${m.reason}`).sort();
	assert.deepEqual(names, ['Ana Rivera:guardian_copy', 'Leo Rivera:member', 'Marco Rivera:guardian_copy', 'Sam Patel:member']);
	// Ana can read it.
	assert.ok(listChannels(as('ana')).some((c) => c.id === dm.id));
});

test('a newly added guardian is copied on the next message', () => {
	const sam = as('coach.sam');
	const leo = as('leo');
	const dm = createDirect(sam, [leo.id]);
	// A step-parent joins the Rivera household.
	const ana = as('ana');
	run("INSERT INTO users (id, email, password_hash, name, household_id, created_at) VALUES ('usr_step', 'step@x.test', 'x', 'Step Parent', ?, '2026-01-01')", ana.householdId!);
	sendMessage(sam, dm.id, 'Practice moved to 6pm');
	const members = all<{ user_id: string }>('SELECT user_id FROM channel_members WHERE channel_id = ?', dm.id).map((r) => r.user_id);
	assert.ok(members.includes('usr_step'));
});

test('under-13 players cannot be messaged and cannot have a login without consent', () => {
	const ana = as('ana');
	const dana = as('coach.dana');
	assert.ok(!contacts(dana).some((c) => c.name.startsWith('Mia')));
	const mia = get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Mia'")!;
	assert.throws(() => createPlayerLogin(ana, mia.id, { email: 'mia@x.test', password: 'password123' }), ApiError);
	const p = createPlayerLogin(ana, mia.id, { email: 'mia@x.test', password: 'password123', parentalConsent: true });
	assert.equal(p.tier, 'child');
	const miaUser = as_raw('mia@x.test');
	assert.throws(() => createDirect(miaUser, [dana.id]), /not available/);
	// Restricted login: can see schedule but not RSVP.
	const evts = listEvents(miaUser, { scope: 'household' });
	assert.ok(evts.length > 0);
	assert.throws(() => setRsvp(miaUser, evts[0].id, mia.id, 'yes'), ApiError);
});

test('teens RSVP for themselves; guardians RSVP for the household', () => {
	const leo = as('leo');
	const hawks = listEvents(leo, { scope: 'household' })[0];
	setRsvp(leo, hawks.id, leo.playerId!, 'no');
	const ngozi = as('ngozi');
	assert.throws(() => setRsvp(ngozi, hawks.id, leo.playerId!, 'yes'), /own household/);
});

test('announcement channels are staff-only for posting', () => {
	const ana = as('ana');
	const ann = listChannels(ana).find((c) => c.kind === 'announcements')!;
	assert.equal(ann.canPost, false);
	assert.throws(() => sendMessage(ana, ann.id, 'hi'), /announcements/);
});

test('teens do not see the parents-only channel', () => {
	const leo = as('leo');
	assert.ok(!listChannels(leo).some((c) => c.kind === 'parents'));
});

test('calendar feed is valid iCal with filters', () => {
	const ana = as('ana');
	const mia = get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Mia'")!;
	const feed = createFeed(ana, 'https://app.example', { scope: 'player', scopeId: mia.id });
	assert.match(feed.webcalUrl, /^webcal:\/\/app\.example\/cal\/.+\.ics$/);
	const token = feed.httpsUrl.split('/cal/')[1].replace('.ics', '');
	const { ics } = renderFeed(token)!;
	assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
	assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
	assert.ok(ics.includes('SUMMARY:Mia – Soccer vs. '));
	assert.ok(!ics.includes('SUMMARY:Sofia'), 'single-kid feed must not include siblings');
	assert.ok(ics.includes('BEGIN:VALARM'));
	for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line}`);
	assert.equal(renderFeed('nope'), null);
});

test('adding a player picks a distinct colour', () => {
	const ana = as('ana');
	const p = addPlayer(ana, { firstName: 'Nina', birthdate: '2022-01-01' });
	assert.match(p.color, /^#[0-9a-f]{6}$/);
	assert.equal(p.tier, 'child');
});

function as_raw(email: string) {
	return toSessionUser(get<any>('SELECT id, email, name, household_id, player_id FROM users WHERE email = ?', email)!);
}
