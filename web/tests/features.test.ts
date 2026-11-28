import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb, now } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createTeam } from '../src/lib/server/teams.ts';
import { listEvents, eventDetail, createEvent } from '../src/lib/server/events.ts';
import { createOrg, createLeague, createDivision, registerTeam, decideRegistration, scheduleDivision, recordScore, division, orgDetail } from '../src/lib/server/orgs.ts';
import { saveRefProfile, placeRef, answerRef, myRefGames } from '../src/lib/server/refs.ts';
import { createSubRequest, openSubRequests, offerSub, decideOffer } from '../src/lib/server/subs.ts';
import { gameVideo, startStream, addMarker, createClip, createPost, profile, getStream } from '../src/lib/server/streams.ts';
import { today } from '../src/lib/server/today.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(who.includes('@') ? who : `${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const playerId = async (first: string, last: string) => (await get<{ id: string }>('SELECT id FROM players WHERE first_name = ? AND last_name = ?', first, last))!.id;

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('a rec center runs a seeded bracket: byes, events on both schedules, winners advance', async () => {
	const admin = await as('ana');
	const org = await createOrg(admin, { name: 'Test Rec Center', city: 'San Mateo' });
	const league = await createLeague(admin, org.id, { name: 'Test Hoops', sport: 'basketball', season: 'Winter' });
	const div = (await createDivision(admin, league.id, { name: '14U Boys', gender: 'boys', format: 'single_elim' })).divisions[0];
	// Three teams: one gets a bye.
	const sam = await as('coach.sam');
	const mike = await as('coach.mike');
	const extra = await createTeam(sam, { name: 'Bracket Test Bears', sport: 'basketball', season: 'Winter' });
	const teams = [await teamId('Harbor Hawks U14B'), await teamId('Peninsula Lightning U13B'), extra.id];
	await assert.rejects(registerTeam(sam, div.id, teams[1]), ApiError, 'only the team’s own coach registers it');
	await registerTeam(sam, div.id, teams[0]);
	await registerTeam(mike, div.id, teams[1]);
	await registerTeam(sam, div.id, teams[2]);
	await assert.rejects(registerTeam(sam, div.id, await teamId('Bayside Barracudas')), ApiError, 'wrong sport');
	for (const t of teams) await decideRegistration(admin, div.id, t, 'accept');
	const scheduled = await scheduleDivision(admin, div.id, { firstGameAt: new Date(Date.now() + 3 * 86400_000).toISOString(), gameMinutes: 60, locationName: 'Main Gym' });
	assert.equal(scheduled.matches.length, 3, '4-slot bracket: two semifinals and a final');
	const final = scheduled.matches.find((m) => m.roundName === 'Final')!;
	const semis = scheduled.matches.filter((m) => m.roundName === 'Semifinal');
	const bye = semis.find((m) => !m.home.teamId || !m.away.teamId)!;
	const real = semis.find((m) => m.home.teamId && m.away.teamId)!;
	assert.equal(bye.status, 'final', 'the top seed has a bye');
	assert.ok(final.home.teamId || final.away.teamId, 'the bye winner is already in the final');
	// The real semifinal is on both teams' schedules, linked to the match.
	const evs = await all<{ team_id: string }>('SELECT team_id FROM events WHERE match_id = ?', real.id);
	assert.deepEqual(evs.map((e) => e.team_id).sort(), [real.home.teamId, real.away.teamId].sort());
	await assert.rejects(recordScore(sam, real.id, { homeScore: 50, awayScore: 40 }), ApiError, 'coaches cannot enter league scores');
	await assert.rejects(recordScore(admin, real.id, { homeScore: 40, awayScore: 40 }), ApiError, 'no ties in a bracket');
	const after = await recordScore(admin, real.id, { homeScore: 52, awayScore: 47 });
	const f = after.matches.find((m) => m.id === final.id)!;
	assert.ok(f.home.teamId && f.away.teamId, 'both finalists known');
	assert.equal((await all('SELECT 1 FROM events WHERE match_id = ?', final.id)).length, 2, 'the final is now on both schedules');
	assert.equal((await division(admin, div.id)).teams.find((t) => t.teamId === real.home.teamId)!.wins, 1);
	assert.ok((await orgDetail(admin, org.id)).canManage);

	// A team can't move or cancel its copy of a league game, only add notes.
	const homeCoach = (await all<{ user_id: string }>("SELECT user_id FROM team_staff WHERE team_id = ? AND role = 'coach'", real.home.teamId))[0].user_id;
	const coach = (await (await import('../src/lib/server/auth.ts')).loadUser(homeCoach))!;
	const finalEv = (await get<{ id: string; starts_at: string }>('SELECT id, starts_at FROM events WHERE match_id = ? AND team_id = ?', final.id, real.home.teamId))!;
	const { updateEvent, cancelEvent, deleteEvent } = await import('../src/lib/server/events.ts');
	await assert.rejects(updateEvent(coach, finalEv.id, { startsAt: new Date(Date.parse(finalEv.starts_at) + 3600_000).toISOString() }), /league game/);
	await assert.rejects(cancelEvent(coach, finalEv.id, null), /league game/);
	await assert.rejects(deleteEvent(coach, finalEv.id), /league game/);
	await updateEvent(coach, finalEv.id, { notes: 'Wear white' });

	// The league moves it: both copies move and both teams hear.
	const { updateMatch } = await import('../src/lib/server/orgs.ts');
	const moved = new Date(Date.parse(finalEv.starts_at) + 86400_000).toISOString();
	await updateMatch(admin, final.id, { startsAt: moved });
	assert.deepEqual((await all<{ starts_at: string }>('SELECT starts_at FROM events WHERE match_id = ?', final.id)).map((e) => e.starts_at), [moved, moved]);
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND title LIKE 'Game moved%'", homeCoach));

	// A corrected semifinal: the final follows the real winner.
	await recordScore(admin, real.id, { homeScore: 40, awayScore: 47 });
	const finalTeams = (await all<{ team_id: string }>('SELECT team_id FROM events WHERE match_id = ?', final.id)).map((e) => e.team_id);
	assert.ok(finalTeams.includes(real.away.teamId!) && !finalTeams.includes(real.home.teamId!), 'the loser’s copy came off, the winner’s went on');
});

test('round robin: everyone plays everyone once', async () => {
	const admin = await as('ana');
	const org = await createOrg(admin, { name: 'RR Org' });
	const league = await createLeague(admin, org.id, { name: 'RR', sport: 'soccer', season: 'Spring' });
	const div = (await createDivision(admin, league.id, { name: 'Open', format: 'round_robin' })).divisions[0];
	const dana = await as('coach.dana');
	const mike = await as('coach.mike');
	await registerTeam(dana, div.id, await teamId('Bayside Thunder U12G'));
	await registerTeam(dana, div.id, await teamId('Bayside Sparks U9G'));
	await registerTeam(mike, div.id, await teamId('San Mateo Strikers U10B'));
	for (const t of (await division(admin, div.id)).teams) await decideRegistration(admin, div.id, t.teamId, 'accept');
	const d = await scheduleDivision(admin, div.id, { firstGameAt: new Date(Date.now() + 86400_000).toISOString() });
	assert.equal(d.matches.length, 3);
	const pairs = new Set(d.matches.map((m) => [m.home.teamId, m.away.teamId].sort().join()));
	assert.equal(pairs.size, 3);
});

test('refs: requested by a coach, accepted, and can see the game with rosters', async () => {
	const ref = await as('ngozi');
	await saveRefProfile(ref, { sports: ['soccer'], city: 'San Mateo' });
	const dana = await as('coach.dana');
	const ev = (await listEvents(dana, { scope: 'team', scopeId: await teamId('Bayside Thunder U12G') })).find((e) => e.type === 'game')!;
	await assert.rejects(placeRef(await as('ana'), { eventId: ev.id, refUserId: ref.id }), ApiError, 'parents cannot place refs');
	const game = await placeRef(dana, { eventId: ev.id, refUserId: ref.id, mode: 'request' });
	assert.equal(game.status, 'requested');
	await answerRef(ref, game.assignmentId, 'accept');
	const mine = await myRefGames(ref);
	const g = mine.find((x) => x.assignmentId === game.assignmentId)!;
	assert.equal(g.status, 'accepted');
	assert.ok(g.teams[0].roster.length >= 10 && g.teams[0].roster.some((p) => p.firstName === 'Mia'));
	assert.ok(await eventDetail(ref, ev.id), 'the ref can open the event');
});

test('subs: a coach asks, another family offers, the team accepts, the game is on their schedule', async () => {
	const dana = await as('coach.dana');
	const sparks = await teamId('Bayside Sparks U9G');
	const ev = (await listEvents(dana, { scope: 'team', scopeId: sparks })).find((e) => e.type === 'game' && !e.matchId && Date.parse(e.startsAt) < Date.now() + 8 * 86400_000)!; // weekly games: 8 days always includes the next one
	const req = await createSubRequest(dana, ev.id, { spots: 1, note: 'Need one more' });
	await assert.rejects(createSubRequest(await as('marco'), ev.id, {}), ApiError, 'parents cannot ask for subs');
	// A parent with no kids on Sparks.
	const pick = (await get<{ email: string }>(
		`SELECT u.email FROM users u WHERE u.email LIKE '%.%@demo.somossports.com' AND u.email NOT LIKE 'coach.%' AND u.player_id IS NULL
		 AND EXISTS (SELECT 1 FROM players p WHERE p.household_id = u.household_id)
		 AND NOT EXISTS (SELECT 1 FROM players p JOIN roster r ON r.player_id = p.id WHERE p.household_id = u.household_id AND r.team_id = ?) ORDER BY u.email LIMIT 1`,
		sparks
	))!.email;
	const outsider = await as(pick);
	const open = await openSubRequests(outsider, { days: 8 });
	assert.ok(open.some((r) => r.id === req.id));
	const kid = (await all<{ id: string }>('SELECT p.id FROM players p JOIN users u ON u.household_id = p.household_id WHERE u.email = ?', pick))[0].id;
	await assert.rejects(offerSub(outsider, req.id, { playerIds: [await playerId('Mia', 'Rivera')] }), ApiError, 'only your own kids');
	const offered = await offerSub(outsider, req.id, { playerIds: [kid], message: 'Happy to help' });
	const offer = offered.offers[0];
	assert.equal(offered.canDecide, false);
	await assert.rejects(decideOffer(outsider, offer.id, 'accept'), ApiError, 'the offering family cannot accept themselves');
	const done = await decideOffer(await as('marco'), offer.id, 'accept');
	assert.equal(done.status, 'filled');
	const theirs = await listEvents(outsider, { scope: 'all', from: new Date(Date.now() - 86400_000).toISOString() });
	const subbed = theirs.find((e) => e.id === ev.id)!;
	assert.ok(subbed.asSub && subbed.players.some((p) => p.id === kid));
	assert.ok((await eventDetail(outsider, ev.id)).address, 'accepted subs get the address');
});

test('game video: go-live window and who can tag what', async () => {
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const later = (await listEvents(dana, { scope: 'team', scopeId: thunder })).find((e) => Date.parse(e.startsAt) > Date.now() + 2 * 3600_000)!;
	const v = await gameVideo(ana, later.id);
	assert.equal(v.canGoLive, false);
	await assert.rejects(startStream(ana, later.id, {}), /an hour before the start/);
	// A finished recording to work with (the media server isn't running in tests).
	const now0 = new Date(Date.now() - 30 * 60_000).toISOString();
	const ev = await createEvent(dana, thunder, { type: 'game', opponent: 'Test FC', startsAt: now0, endsAt: new Date(Date.now() + 30 * 60_000).toISOString() });
	await run(
		"INSERT INTO streams (id, event_id, started_by, provider, provider_ref, status, started_at, ended_at, duration_seconds, recording_url, playback_url, created_at) VALUES ('str_test', ?, ?, 'local', 'str_test', 'ready', ?, ?, 3600, '/nonexistent.mp4', '/media/str_test/recording.mp4', ?)",
		ev.id,
		ana.id,
		now0,
		now(),
		now()
	);
	const mia = await playerId('Mia', 'Rivera');
	await assert.rejects(addMarker(ana, 'str_test', { atSeconds: 60, kind: 'score' }), ApiError, 'parents cannot tag the game');
	await addMarker(dana, 'str_test', { atSeconds: 61, kind: 'score', label: 'Goal', playerId: mia });
	await addMarker(ana, 'str_test', { atSeconds: 62, kind: 'moment', label: 'Mia’s great pass', playerId: mia });
	const wei = await as('wei');
	const forAna = await getStream(ana, 'str_test');
	const forWei = await getStream(wei, 'str_test');
	assert.equal(forAna.markers.length, 2);
	assert.deepEqual(forWei.markers.map((m) => m.kind), ['score'], 'other families only see team tags');
	await assert.rejects(createClip(ana, 'str_test', { startSeconds: 0, endSeconds: 400 }), /3 minutes/);
	const clip = await createClip(wei, 'str_test', { startSeconds: 55, endSeconds: 75, title: 'Goal!' });
	assert.equal(clip.status === 'pending' || clip.status === 'failed', true);
	// Pretend it was cut, then post it.
	await run("UPDATE clips SET status = 'ready', file_url = '/media/clips/x.mp4', playback_url = '/media/clips/x.mp4' WHERE id = ?", clip.id);
	await assert.rejects(createPost(await as('leo'), { clipId: clip.id, visibility: 'public' }), ApiError, 'Leo is not on this team');
	await createPost(wei, { clipId: clip.id, caption: 'Family only', visibility: 'family' });
	await assert.rejects(createPost(wei, { clipId: clip.id, visibility: 'public' }), /keeps its clips to families/, 'public clips are off until the coach allows them');
	await run('UPDATE teams SET public_clips = 1 WHERE id = (SELECT e.team_id FROM streams s JOIN events e ON e.id = s.event_id WHERE s.id = ?)', 'str_test');
	await createPost(wei, { clipId: clip.id, caption: 'For everyone', visibility: 'public' });
	assert.equal((await profile(wei, wei.id)).posts.length, 2);
	assert.deepEqual((await profile(ana, wei.id)).posts.map((p) => p.caption), ['For everyone'], 'others only see public posts');
});

test('today lists today’s events with go-live and streams', async () => {
	const ana = await as('ana');
	const from = new Date(Date.now() - 12 * 3600_000).toISOString();
	const t = await today(ana, { from, to: new Date(Date.now() + 12 * 3600_000).toISOString() });
	assert.ok(t.events.length > 0);
	assert.ok(t.events.every((e) => Date.parse(e.endsAt) >= Date.parse(from)));
});

test('past games: newest first, with the final score, result and nothing from the future', async () => {
	const { setScore, pastGames } = await import('../src/lib/server/scores.ts');
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
	const won = await createEvent(dana, thunder, { type: 'game', opponent: 'Past Eagles', startsAt: day(-3), endsAt: day(-3 + 1 / 24) } as any);
	const unscored = await createEvent(dana, thunder, { type: 'game', opponent: 'Past Hawks', startsAt: day(-1), endsAt: day(-1 + 1 / 24) } as any);
	const future = await createEvent(dana, thunder, { type: 'game', opponent: 'Future Owls', startsAt: day(5), endsAt: day(5 + 1 / 24) } as any);
	const wonId = (won as { id: string }).id;
	await setScore(dana, wonId, { us: 3, them: 1, status: 'final' });
	const games = await pastGames(await as('ana'), thunder);
	const ids = games.map((g) => g.eventId);
	assert.ok(!ids.includes((future as { id: string }).id));
	assert.ok(ids.indexOf((unscored as { id: string }).id) < ids.indexOf(wonId), 'newest first');
	const w = games.find((g) => g.eventId === wonId)!;
	assert.deepEqual([w.us, w.them, w.result], [3, 1, 'W']);
	assert.equal(games.find((g) => g.eventId === (unscored as { id: string }).id)!.result, null);
});

test('a team can take back an accepted sub, and cancelling the request ends their access', async () => {
	const { removeSub, cancelSubRequest } = await import('../src/lib/server/subs.ts');
	const dana = await as('coach.dana');
	const sparks = await teamId('Bayside Sparks U9G');
	const games = (await listEvents(dana, { scope: 'team', scopeId: sparks })).filter((e) => e.type === 'game' && !e.matchId && Date.parse(e.startsAt) > Date.now());
	const pick = (await get<{ email: string }>(
		`SELECT u.email FROM users u WHERE u.email LIKE '%.%@demo.somossports.com' AND u.email NOT LIKE 'coach.%' AND u.player_id IS NULL
		 AND EXISTS (SELECT 1 FROM players p WHERE p.household_id = u.household_id)
		 AND NOT EXISTS (SELECT 1 FROM players p JOIN roster r ON r.player_id = p.id WHERE p.household_id = u.household_id AND r.team_id = ?) ORDER BY u.email DESC LIMIT 1`,
		sparks
	))!.email;
	const family = await as(pick);
	const kid = (await all<{ id: string }>('SELECT p.id FROM players p JOIN users u ON u.household_id = p.household_id WHERE u.email = ?', pick))[0].id;
	const onTheirSchedule = async (eventId: string) => (await listEvents(family, { scope: 'all', from: new Date(Date.now() - 86400_000).toISOString() })).some((e) => e.id === eventId);

	for (const [game, takeBack] of [[games[1], 'remove'], [games[2], 'cancel']] as const) {
		const req = await createSubRequest(dana, game.id, { spots: 1 });
		const offer = (await offerSub(family, req.id, { playerIds: [kid] })).offers[0];
		await decideOffer(dana, offer.id, 'accept');
		assert.ok(await onTheirSchedule(game.id));
		if (takeBack === 'remove') {
			await assert.rejects(removeSub(family, offer.id), ApiError, 'only the team’s coaches');
			await removeSub(dana, offer.id);
		} else await cancelSubRequest(dana, req.id);
		assert.ok(!(await onTheirSchedule(game.id)), `${takeBack}: the game leaves their schedule`);
		assert.ok(await get("SELECT 1 FROM notifications WHERE kind = 'sub_decision' AND body LIKE '%doesn''t need%' AND user_id IN (SELECT id FROM users WHERE email = ?)", pick));
	}
});
