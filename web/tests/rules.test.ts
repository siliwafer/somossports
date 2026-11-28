import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail, checkCredentials, createSession, userForToken } from '../src/lib/server/auth.ts';
import { listEvents, setRsvp, displayTitle, offerRide, joinRide } from '../src/lib/server/events.ts';
import { createDirect, sendMessage, listChannels, contacts, listMessages, channelInfo, attachmentBytes, linksIn } from '../src/lib/server/chat.ts';
import { createFeed, renderFeed } from '../src/lib/server/calendar.ts';
import { addPlayer, createPlayerLogin, getHousehold, confirmConsent, revokeConsentByToken, removePlayerLogin } from '../src/lib/server/households.ts';
import { signup, confirmEmail, requestPasswordReset, resetPassword, changePassword, exportData, deleteAccount } from '../src/lib/server/accounts.ts';
import { limit } from '../src/lib/server/ratelimit.ts';
import { outbox } from '../src/lib/server/email.ts';
import { ApiError } from '../src/lib/server/errors.ts';
import { discoverTeams, requestToJoin, listRequests, decideRequest } from '../src/lib/server/discover.ts';
import { getTeam, updateTeam } from '../src/lib/server/teams.ts';

process.env.NODE_ENV = 'test';
const ORIGIN = 'https://app.example';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const byEmail = async (email: string) => (await loadUser((await findUserByEmail(email))!.id))!;
const playerId = async (name: string) => (await get<{ id: string }>('SELECT id FROM players WHERE first_name = ?', name))!.id;
/** The link in the newest email to this address. */
const lastLink = (to: string) => {
	const mail = [...outbox].reverse().find((m) => m.to === to);
	assert.ok(mail, `no email to ${to}`);
	return mail.text.match(/https?:\/\/\S+\/(verify|reset|consent(?:\/revoke)?)\/([\w-]+)/)!;
};

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('event title follows the proposal format', () => {
	const t = displayTitle({ type: 'game', title: null, opponent: 'Eagles', home_away: 'away', sport: 'soccer', team_name: 'X', status: 'scheduled' }, ['Mia']);
	assert.equal(t, 'Mia – Soccer vs. Eagles (Away)');
	assert.equal(
		displayTitle({ type: 'practice', title: null, opponent: null, home_away: null, sport: 'soccer', team_name: 'X', status: 'cancelled' }, ['Mia', 'Ava']),
		'CANCELLED: Mia & Ava – Soccer practice'
	);
});

test('event titles use the sport\'s own words', () => {
	const base = { title: null, opponent: null, home_away: null, team_name: 'X', status: 'scheduled' as const };
	assert.equal(displayTitle({ ...base, type: 'game', sport: 'swimming' }, ['Mia']), 'Mia – Swimming meet');
	assert.equal(displayTitle({ ...base, type: 'practice', sport: 'track' }, ['Mia']), 'Mia – Track & field practice');
	assert.equal(displayTitle({ ...base, type: 'game', sport: 'quidditch' }, ['Mia']), 'Mia – Quidditch game');
});

test('family calendar merges every player and flags overlaps', async () => {
	const events = await listEvents(await as('ana'), { scope: 'household' });
	const kids = new Set(events.flatMap((e) => e.players.map((p) => p.firstName)));
	assert.deepEqual([...kids].sort(), ['Leo', 'Mia', 'Sofia']);
	const conflicted = events.filter((e) => e.conflicts.length);
	assert.ok(conflicted.length >= 2, 'Mia and Sofia Saturday games should overlap');
	assert.ok(conflicted.some((e) => e.displayTitle.startsWith('Sofia')));
});

test('both guardians see the same household, each with their own login', async () => {
	const ana = await as('ana');
	const marco = await as('marco');
	assert.equal(ana.householdId, marco.householdId);
	assert.equal((await listEvents(ana, { scope: 'household' })).length, (await listEvents(marco, { scope: 'household' })).length);
});

test('a coach messaging a teen copies every guardian', async () => {
	const dm = await createDirect(await as('coach.sam'), [(await as('leo')).id]);
	const names = dm.members!.map((m) => `${m.name}:${m.reason}`).sort();
	assert.deepEqual(names, ['Ana Rivera:guardian_copy', 'Leo Rivera:member', 'Marco Rivera:guardian_copy', 'Sam Patel:member']);
	assert.ok((await listChannels(await as('ana'))).some((c) => c.id === dm.id));
});

test('a newly added guardian is copied on the next message', async () => {
	const sam = await as('coach.sam');
	const dm = await createDirect(sam, [(await as('leo')).id]);
	const ana = await as('ana');
	await run("INSERT INTO users (id, email, password_hash, name, household_id, created_at) VALUES ('usr_step', 'step@x.test', 'x', 'Step Parent', ?, '2026-01-01')", ana.householdId!);
	await sendMessage(sam, dm.id, 'Practice moved to 6pm');
	const members = (await all<{ user_id: string }>('SELECT user_id FROM channel_members WHERE channel_id = ?', dm.id)).map((r) => r.user_id);
	assert.ok(members.includes('usr_step'));
	await run("DELETE FROM users WHERE id = 'usr_step'");
});

test('under-13 players cannot be messaged', async () => {
	assert.ok(!(await contacts(await as('coach.dana'))).some((c) => c.name.startsWith('Mia')));
});

test('teens RSVP for themselves; guardians RSVP for the household', async () => {
	const leo = await as('leo');
	const hawks = (await listEvents(leo, { scope: 'household' }))[0];
	await setRsvp(leo, hawks.id, leo.playerId!, 'no');
	await assert.rejects(setRsvp(await as('ngozi'), hawks.id, leo.playerId!, 'yes'), /own household/);
});

test('announcement channels are staff-only for posting', async () => {
	const ana = await as('ana');
	const ann = (await listChannels(ana)).find((c) => c.kind === 'announcements')!;
	assert.equal(ann.canPost, false);
	await assert.rejects(sendMessage(ana, ann.id, 'hi'), /announcements/);
});

test('chat carries photos and documents, and the info screen lists them with links and members', async () => {
	const ana = await as('ana');
	const room = (await listChannels(ana)).find((c) => c.kind === 'team')!;
	const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a6a10000000049454e44ae426082', 'hex');
	const sent = await sendMessage(ana, room.id, '', [{ name: 'goal.png', data: png.toString('base64') }, { name: 'Waiver.pdf', data: Buffer.from('%PDF-1.4 test').toString('base64') }]);
	assert.deepEqual(sent.attachments?.map((a) => [a.kind, a.type]), [['photo', 'image/png'], ['file', 'application/pdf']]);
	await assert.rejects(sendMessage(ana, room.id, '', [{ name: 'run.exe', data: Buffer.from('MZ').toString('base64') }]), /photos, PDFs/);
	await assert.rejects(sendMessage(ana, room.id, ''), /empty/);

	// Members can fetch the bytes only with the signed URL.
	const url = new URL(sent.attachments![0].url, ORIGIN);
	const att = await attachmentBytes(sent.attachments![0].id, url.searchParams.get('t'));
	assert.equal(att?.bytes.length, png.length);
	assert.equal(await attachmentBytes(sent.attachments![0].id, 'nope'), null);

	await sendMessage(ana, room.id, `Directions: https://maps.example.com/x?y=1. Event: ${ORIGIN}/events/nope and ${ORIGIN}/teams/${room.teamId}`);
	const listed = (await listMessages(ana, room.id)).find((m) => m.id === sent.id)!;
	assert.equal(listed.attachments?.length, 2);
	assert.equal((await listChannels(ana)).find((c) => c.id === room.id)!.lastMessage!.body.startsWith('Directions'), true);

	const info = await channelInfo(ana, room.id, ORIGIN);
	assert.equal(info.photos[0].name, 'goal.png');
	assert.equal(info.files[0].name, 'Waiver.pdf');
	const byUrl = Object.fromEntries(info.links.map((l) => [l.url, l]));
	assert.equal(byUrl['https://maps.example.com/x?y=1'].path, null);
	assert.equal(byUrl['https://maps.example.com/x?y=1'].title, 'maps.example.com');
	assert.equal(byUrl[`${ORIGIN}/teams/${room.teamId}`].title, room.teamName);
	assert.equal(byUrl[`${ORIGIN}/events/nope`].path, '/events/nope');
	assert.ok(info.members.some((m) => m.you && m.name === ana.name));
	assert.ok(info.members.some((m) => m.role === 'Coach'));
	assert.equal(info.members.findIndex((m) => m.role === 'Coach'), 0);
	assert.deepEqual(linksIn('see (https://a.example/b), ok'), ['https://a.example/b']);
});

test('teens do not see the parents-only channel', async () => {
	assert.ok(!(await listChannels(await as('leo'))).some((c) => c.kind === 'parents'));
});

test('calendar feed is valid iCal with filters', async () => {
	const feed = await createFeed(await as('ana'), ORIGIN, { scope: 'player', scopeId: await playerId('Mia') });
	assert.match(feed.webcalUrl, /^webcal:\/\/app\.example\/cal\/.+\.ics$/);
	const token = feed.httpsUrl.split('/cal/')[1].replace('.ics', '');
	const { ics } = (await renderFeed(token))!;
	assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
	assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
	assert.ok(ics.includes('SUMMARY:Mia – Soccer vs. '));
	assert.ok(!ics.includes('SUMMARY:Sofia'), 'single-kid feed must not include siblings');
	assert.ok(ics.includes('BEGIN:VALARM'));
	for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line}`);
	assert.equal(await renderFeed('nope'), null);
});

test('adding a player picks a distinct colour', async () => {
	const p = await addPlayer(await as('ana'), { firstName: 'Nina', birthdate: '2022-01-01' });
	assert.match(p.color, /^#[0-9a-f]{6}$/);
	assert.equal(p.tier, 'child');
});

test('the last seat on a ride cannot be double-booked', async () => {
	const wei = await as('wei');
	const ev = (await listEvents(wei, { scope: 'household' })).find((e) => e.type === 'game')!;
	const ride = (await offerRide(wei, ev.id, { direction: 'to', seats: 1 })).rides.find((r) => r.driverId === wei.id && r.seats === 1)!;
	const ana = await as('ana');
	const ava = await playerId('Ava');
	const mia = await playerId('Mia');
	const results = await Promise.allSettled([joinRide(wei, ride.id, ava), joinRide(ana, ride.id, mia)]);
	assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
	assert.equal((await get<{ n: number }>('SELECT COUNT(*) n FROM ride_passengers WHERE ride_id = ?', ride.id))!.n, 1);
});

// ---------- Hardening ----------

test('sign-up sends a verification email; the link verifies the address once', async () => {
	const u = await signup({ name: 'Pat Kim', email: 'Pat@Example.com', password: 'a-good-password' }, ORIGIN);
	assert.equal(u.email, 'pat@example.com', 'emails are stored lower-case');
	assert.equal(u.emailVerified, false);
	const [, kind, token] = lastLink('pat@example.com');
	assert.equal(kind, 'verify');
	await confirmEmail(token);
	assert.equal((await byEmail('pat@example.com')).emailVerified, true);
	await assert.rejects(confirmEmail(token), /expired or was already used/);
	await assert.rejects(signup({ name: 'Pat', email: 'PAT@example.com', password: 'another-password' }, ORIGIN), /already exists/);
});

test('password reset: one-time link, signs out everywhere, never reveals accounts', async () => {
	const u = await byEmail('pat@example.com');
	const session = await createSession(u.id, 'ios');
	const before = outbox.length;
	await requestPasswordReset('nobody@example.com', ORIGIN);
	assert.equal(outbox.length, before, 'no email for unknown addresses');
	await requestPasswordReset('pat@example.com', ORIGIN);
	const [, kind, token] = lastLink('pat@example.com');
	assert.equal(kind, 'reset');
	await assert.rejects(resetPassword(token, 'short', ORIGIN), /at least 8/);
	await resetPassword(token, 'brand-new-password', ORIGIN);
	assert.equal(await userForToken(session), null, 'old sessions are revoked');
	assert.ok(await checkCredentials('pat@example.com', 'brand-new-password'));
	assert.equal(await checkCredentials('pat@example.com', 'a-good-password'), null);
	await assert.rejects(resetPassword(token, 'yet-another-password', ORIGIN), /expired or was already used/);
});

test('changing a password needs the current one and keeps only this device signed in', async () => {
	const u = await byEmail('pat@example.com');
	const here = await createSession(u.id, 'web');
	const other = await createSession(u.id, 'android');
	await assert.rejects(changePassword(u, 'wrong-password', 'next-password-1', here, ORIGIN), /current password is wrong/);
	await changePassword(u, 'brand-new-password', 'next-password-1', here, ORIGIN);
	assert.ok(await userForToken(here));
	assert.equal(await userForToken(other), null);
});

test('an under-13 login needs emailed parental consent, which the parent can revoke', async () => {
	const ana = await as('ana');
	const sofia = await playerId('Sofia');
	await assert.rejects(createPlayerLogin(ana, sofia, { email: 'sofia@x.test', password: 'password123' }, ORIGIN), ApiError);
	const pending = await createPlayerLogin(ana, sofia, { email: 'sofia@x.test', password: 'password123', parentalConsent: true }, ORIGIN);
	assert.equal(pending.hasLogin, false, 'no login until the parent confirms');
	assert.equal(pending.consentPending, true);
	const [, kind, token] = lastLink(ana.email);
	assert.equal(kind, 'consent');
	assert.match([...outbox].reverse().find((m) => m.to === ana.email)!.text, /cannot send or receive messages/);

	await confirmConsent(token, ORIGIN);
	const sofiaUser = await byEmail('sofia@x.test');
	const p = (await getHousehold(ana)).players.find((x) => x.id === sofia)!;
	assert.equal(p.hasLogin, true);
	assert.equal(p.consentVerified, true);
	// Restricted: schedule yes; messaging and RSVPs no.
	assert.ok((await listEvents(sofiaUser, { scope: 'household' })).length > 0);
	await assert.rejects(createDirect(sofiaUser, [ana.id]), /not available/);
	const ev = (await listEvents(sofiaUser, { scope: 'household' })).find((e) => e.players.some((x) => x.id === sofia))!;
	await assert.rejects(setRsvp(sofiaUser, ev.id, sofia, 'yes'), ApiError);

	// The confirmation email's revoke link deletes the login.
	const [, revokeKind, revokeToken] = lastLink(ana.email);
	assert.equal(revokeKind, 'consent/revoke');
	await revokeConsentByToken(revokeToken);
	assert.equal(await findUserByEmail('sofia@x.test'), undefined);
	assert.equal((await getHousehold(ana)).players.find((x) => x.id === sofia)!.consentVerified, false);
});

test('an unverified guardian cannot request parental consent', async () => {
	const u = await signup({ name: 'Lee Fox', email: 'lee.fox@example.com', password: 'password123', householdName: 'Fox family' }, ORIGIN);
	const kid = await addPlayer(u, { firstName: 'Kit', birthdate: '2020-05-05' });
	await assert.rejects(createPlayerLogin(u, kid.id, { email: 'kit@x.test', password: 'password123', parentalConsent: true }, ORIGIN), /Confirm your own email/);
	await removePlayerLogin(u, kid.id); // harmless with no login
});

test('rate limits trip after the allowed number of attempts', async () => {
	const l = { max: 3, window: 60 };
	for (let i = 0; i < 3; i++) await limit('test:key', l);
	await assert.rejects(limit('test:key', l), (err: ApiError) => err.status === 429 && (err.retryAfter ?? 0) > 0);
});

test('data export includes the household and children', async () => {
	const data = await exportData(await as('ana'));
	assert.equal((data.account as { email: string }).email, 'ana@demo.somossports.com');
	assert.ok(data.players.length >= 3);
	assert.ok(data.rsvps.length > 0);
	assert.ok(!JSON.stringify(data).includes('scrypt$'), 'no password hashes');
});

test('deleting the last guardian removes the household and its children', async () => {
	const u = await byEmail('lee.fox@example.com');
	await assert.rejects(deleteAccount(u, 'wrong'), /password is wrong/);
	await deleteAccount(u, 'password123');
	assert.equal(await findUserByEmail('lee.fox@example.com'), undefined);
	assert.equal(await get("SELECT 1 FROM players WHERE first_name = 'Kit'"), undefined);
	// A guardian with a co-parent leaves the household intact.
	const marco = await as('marco');
	const before = (await getHousehold(await as('ana'))).players.length;
	await deleteAccount(marco, 'somossports-demo');
	assert.equal((await getHousehold(await as('ana'))).players.length, before);
});

test('discover lists only listed teams, with no players in them', async () => {
	const ana = await as('ana');
	const { teams, sports } = await discoverTeams(ana, {});
	assert.ok(teams.length >= 8);
	assert.ok(sports.some((s) => s.id === 'swimming' && s.label === 'Swimming'));
	const json = JSON.stringify(teams);
	for (const kid of ['Mia', 'Ava', 'Leo', 'Jayden', 'Lily']) assert.ok(!json.includes(kid), `${kid} leaked into Discover`);
	const thunder = teams.find((t) => t.name === 'Bayside Thunder U12G')!;
	assert.deepEqual(thunder.myPlayerIds, [await playerId('Mia')]);
	assert.equal((await discoverTeams(ana, { sport: 'swimming' })).teams.length, 1);
	assert.ok((await discoverTeams(ana, { q: 'belmont' })).teams.every((t) => t.city === 'Belmont'));
	// Girls filter keeps coed teams and drops boys' teams.
	const girls = (await discoverTeams(ana, { gender: 'girls' })).teams;
	assert.ok(girls.some((t) => t.gender === 'coed') && !girls.some((t) => t.gender === 'boys'));
	await updateTeam(await as('coach.sam'), (await discoverTeams(ana, { q: 'Harbor Hawks' })).teams[0].id, { listed: false });
	assert.ok(!(await discoverTeams(ana, { q: 'Harbor Hawks' })).teams.length, 'unlisted teams disappear');
});

test('a family asks to join, the coach accepts, the player is on the roster', async () => {
	const wei = await as('wei');
	const team = (await discoverTeams(wei, { q: 'Peninsula Volleyball' })).teams[0];
	const ava = await playerId('Ava');
	await assert.rejects(requestToJoin(await as('leo'), team.id, { playerIds: [await playerId('Leo')] }), ApiError, 'players cannot send requests');
	await assert.rejects(requestToJoin(wei, team.id, { playerIds: [await playerId('Mia')] }), ApiError, 'only your own kids');
	assert.equal((await requestToJoin(wei, team.id, { playerIds: [ava], message: 'Hi!' })).requested, 1);
	assert.equal((await requestToJoin(wei, team.id, { playerIds: [ava] })).requested, 0, 'no duplicate requests');
	assert.deepEqual((await discoverTeams(wei, { q: 'Peninsula Volleyball' })).teams[0].requests, [{ playerId: ava, status: 'pending' }]);
	await assert.rejects(listRequests(await as('coach.dana'), team.id), ApiError, 'other coaches cannot see requests');
	const priya = await as('coach.priya');
	const open = await listRequests(priya, team.id);
	const req = open.find((r) => r.playerId === ava)!;
	assert.equal(req.playerName, 'Ava Chen');
	assert.equal((await getTeam(priya, team.id)).pendingRequests, open.length);
	assert.ok(!(await decideRequest(priya, team.id, req.id, 'accept')).some((r) => r.playerId === ava));
	assert.ok((await getTeam(priya, team.id)).roster.some((r) => r.playerId === ava));
	const notes = await all<{ title: string }>("SELECT title FROM notifications WHERE user_id = ? AND kind = 'join_decision'", wei.id);
	assert.equal(notes.length, 1);
});

test('a team that is full takes no requests', async () => {
	const ana = await as('ana');
	const flag = (await discoverTeams(ana, { sport: 'flag-football' })).teams[0];
	await updateTeam(await as('coach.priya'), flag.id, { recruiting: false });
	await assert.rejects(requestToJoin(ana, flag.id, { playerIds: [await playerId('Sofia')] }), /isn't taking new players/);
});
