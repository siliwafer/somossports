/**
 * Demo data for organizations, refs, subs and the Today tab, on top of
 * seed.ts and community.ts:
 *  - San Mateo Parks & Rec (rec.admin@) runs Winter Youth Basketball (a seeded
 *    14U boys bracket, scheduled, with refs) and Spring Soccer (taking
 *    registrations; Thunder is waiting to be accepted).
 *  - Central Park Stadium, a venue with a seating chart (scripts/venues.ts).
 *  - Two refs (ref.marcus@, ref.olivia@) with games, one waiting for a yes.
 *  - Open sub requests in the next few days, with offers.
 *  - A Thunder game and a Hawks game happening right now, so Today has
 *    something live and parents can go live.
 */
import { get, run, now } from '../src/lib/server/db.ts';
import { loadUser, type SessionUser } from '../src/lib/server/auth.ts';
import { signup } from '../src/lib/server/accounts.ts';
import { createTeam } from '../src/lib/server/teams.ts';
import { createEvent } from '../src/lib/server/events.ts';
import { createOrg, createLeague, createDivision, registerTeam, decideRegistration, scheduleDivision, addOrgRole, league as getLeague } from '../src/lib/server/orgs.ts';
import { saveRefProfile, placeRef, answerRef } from '../src/lib/server/refs.ts';
import { createSubRequest, offerSub, decideOffer } from '../src/lib/server/subs.ts';
import { setPublic } from '../src/lib/server/publicpages.ts';
import { setDivisionFee, createTeamCharge } from '../src/lib/server/payments.ts';
import { createForm } from '../src/lib/server/forms.ts';
import { setScore, addStat } from '../src/lib/server/scores.ts';
import { addSelfAsPlayer, setSubAvailability, saveRoles } from '../src/lib/server/roles.ts';
import { updateProfile } from '../src/lib/server/profiles.ts';
import { createTrip, addScout } from '../src/lib/server/trips.ts';
import { seedVenue } from './venues.ts';

export async function seedLeagues(opts: {
	password: string;
	signupDemo: (input: Parameters<typeof signup>[0]) => Promise<SessionUser>;
	at: (dayOffset: number, hour: number, minute?: number) => string;
}) {
	const { signupDemo, password } = opts;
	const reload = async (u: SessionUser) => (await loadUser(u.id))!;
	const byEmail = async (e: string) => reload({ id: (await get<{ id: string }>('SELECT id FROM users WHERE email = ?', `${e}@demo.somossports.com`))!.id } as SessionUser);
	const team = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;

	// --- Organization ---
	const admin = await signupDemo({ name: 'Pat Morgan', email: 'rec.admin@demo.somossports.com', password });
	const org = await createOrg(admin, { name: 'San Mateo Parks & Rec', kind: 'rec_center', city: 'San Mateo', about: 'City youth and adult leagues at Central Park and the Recreation Center.' });
	await addOrgRole(admin, org.id, 'director@demo.somossports.com', 'scheduler');
	await seedVenue(admin, org.id);

	// --- Refs ---
	const marcus = await signupDemo({ name: 'Marcus Bell', email: 'ref.marcus@demo.somossports.com', password });
	const olivia = await signupDemo({ name: 'Olivia Hart', email: 'ref.olivia@demo.somossports.com', password });
	await saveRefProfile(marcus, { sports: ['basketball', 'soccer'], city: 'San Mateo', bio: 'Certified since 2015. Youth basketball and soccer.' });
	await saveRefProfile(olivia, { sports: ['soccer', 'volleyball', 'basketball'], city: 'Foster City', bio: 'Grade 8 soccer ref, volleyball line judge.' });
	await saveRefProfile(await byEmail('coach.tony'), { sports: ['baseball', 'softball'], city: 'Belmont' });

	// --- Winter basketball: a 6-team 14U boys bracket (two byes) ---
	const hoops = await createLeague(admin, org.id, { name: 'Winter Youth Basketball', sport: 'basketball', season: 'Winter 2026' });
	await createDivision(admin, hoops.id, { name: '14U Boys', ageGroup: '14U', gender: 'boys', format: 'single_elim', maxTeams: 8 });
	await createDivision(admin, hoops.id, { name: '12U Coed', ageGroup: '12U', gender: 'coed', format: 'round_robin', maxTeams: 6 });
	const [boys14, coed12] = (await getLeague(admin, hoops.id)).divisions;
	const sam = await byEmail('coach.sam');
	const mike = await byEmail('coach.mike');
	const jason = await byEmail('coach.jason');
	const tony = await byEmail('coach.tony');
	const extra = [
		await createTeam(jason, { name: 'Foster City Flyers 14U', sport: 'basketball', season: 'Winter 2026', ageGroup: '14U', color: '#0e7490', level: 'rec', gender: 'boys', city: 'Foster City' }),
		await createTeam(tony, { name: 'Belmont Bears 14U', sport: 'basketball', season: 'Winter 2026', ageGroup: '14U', color: '#92400e', level: 'rec', gender: 'boys', city: 'Belmont' }),
		await createTeam(jason, { name: 'Hillsdale Hoopers', sport: 'basketball', season: 'Winter 2026', ageGroup: '14U', color: '#4338ca', level: 'rec', gender: 'boys', city: 'San Mateo' }),
		await createTeam(tony, { name: 'Redwood Shores Rockets', sport: 'basketball', season: 'Winter 2026', ageGroup: '14U', color: '#be123c', level: 'rec', gender: 'boys', city: 'Redwood City' })
	];
	await registerTeam(sam, boys14.id, await team('Harbor Hawks U14B'));
	await registerTeam(mike, boys14.id, await team('Peninsula Lightning U13B'));
	for (const [i, t] of extra.entries()) await registerTeam(i % 2 === 0 ? jason : tony, boys14.id, t.id);
	for (const t of [await team('Harbor Hawks U14B'), await team('Peninsula Lightning U13B'), ...extra.map((x) => x.id)])
		await decideRegistration(admin, boys14.id, t, 'accept');
	const nextSat = ((6 - new Date().getUTCDay() + 7) % 7) || 7;
	const bracket = await scheduleDivision(admin, boys14.id, {
		firstGameAt: opts.at(nextSat, 15),
		gameMinutes: 60,
		daysBetweenRounds: 7,
		locationName: 'San Mateo Recreation Center Gym',
		address: '2600 Ralston Ave, Belmont, CA'
	});
	// Refs on the first-round games: Marcus confirmed, Olivia asked.
	const firstRound = bracket.matches.filter((m) => m.round === 1 && m.home.teamId && m.away.teamId);
	for (const [i, m] of firstRound.entries()) {
		await placeRef(admin, { matchId: m.id, refUserId: marcus.id, mode: 'assign' });
		if (i === 0) await placeRef(admin, { matchId: m.id, refUserId: olivia.id, role: 'assistant', mode: 'request', note: 'Can you run the clock too?' });
	}
	// 12U coed: two teams registered, one waiting for the rec center.
	const coedTeam = await createTeam(mike, { name: 'San Mateo Swish 12U', sport: 'basketball', season: 'Winter 2026', ageGroup: '12U', color: '#ca8a04', level: 'rec', gender: 'coed', city: 'San Mateo' });
	await registerTeam(mike, coed12.id, coedTeam.id);
	await decideRegistration(admin, coed12.id, coedTeam.id, 'accept');
	const coed2 = await createTeam(jason, { name: 'Foster City Hoops 12U', sport: 'basketball', season: 'Winter 2026', ageGroup: '12U', color: '#059669', level: 'rec', gender: 'coed', city: 'Foster City' });
	await registerTeam(jason, coed12.id, coed2.id);

	// --- Spring soccer: open for registration ---
	const soccer = await createLeague(admin, org.id, { name: 'Spring Rec Soccer', sport: 'soccer', season: 'Spring 2027' });
	await createDivision(admin, soccer.id, { name: 'U12 Girls', ageGroup: 'U12', gender: 'girls', format: 'single_elim', maxTeams: 8 });
	await createDivision(admin, soccer.id, { name: 'U10 Coed', ageGroup: 'U10', gender: 'coed', format: 'round_robin', maxTeams: 8 });
	await createDivision(admin, soccer.id, { name: 'Adult Coed Open', gender: 'open', format: 'round_robin' });
	const [u12g] = (await getLeague(admin, soccer.id)).divisions;
	await registerTeam(await byEmail('coach.dana'), u12g.id, await team('Bayside Thunder U12G'));

	// --- Right now: a Thunder game and a Hawks game, so Today has something on and parents can go live ---
	const dana = await byEmail('coach.dana');
	const nowGame = (offsetMin: number, len: number) => ({
		startsAt: new Date(Date.now() + offsetMin * 60_000).toISOString(),
		endsAt: new Date(Date.now() + (offsetMin + len) * 60_000).toISOString()
	});
	const thunderNow = await createEvent(dana, await team('Bayside Thunder U12G'), {
		type: 'game', opponent: 'Burlingame Blaze', homeAway: 'home', ...nowGame(-20, 90),
		locationName: 'Bayside Park Field 3', address: '1200 Shoreline Dr, San Mateo, CA', notes: 'Scrimmage. Bring both jerseys.'
	});
	await createEvent(sam, await team('Harbor Hawks U14B'), {
		type: 'game', opponent: 'Menlo Park Mavericks', homeAway: 'away', ...nowGame(150, 75),
		locationName: 'Menlo Park Rec Gym', address: '700 Alma St, Menlo Park, CA'
	});
	await placeRef(dana, { eventId: thunderNow.id, refUserId: olivia.id, mode: 'assign' });

	// --- Subs ---
	const ana = await byEmail('ana');
	const lightningGame = await get<{ id: string }>(
		"SELECT e.id FROM events e JOIN teams t ON t.id = e.team_id WHERE t.name = 'Peninsula Lightning U13B' AND e.type = 'game' AND e.starts_at > ? ORDER BY e.starts_at LIMIT 1",
		now()
	);
	if (lightningGame) {
		const req = await createSubRequest(mike, lightningGame.id, { spots: 2, position: 'Guard', note: 'Two players out sick. 12–13 year olds, any experience.' });
		await offerSub(ana, req.id, { playerIds: [(await get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Leo' AND last_name = 'Rivera'"))!.id], message: 'Leo plays guard for the Hawks and is free.' });
	}
	const soccerGame = await get<{ id: string }>(
		"SELECT e.id FROM events e JOIN teams t ON t.id = e.team_id WHERE t.name = 'San Mateo Strikers U10B' AND e.type = 'game' AND e.starts_at > ? ORDER BY e.starts_at LIMIT 1",
		now()
	);
	if (soccerGame) await createSubRequest(mike, soccerGame.id, { spots: 1, position: 'Goalkeeper', note: 'Our keeper is away. Gloves provided.' });
	const vbGame = await get<{ id: string }>(
		"SELECT e.id FROM events e JOIN teams t ON t.id = e.team_id WHERE t.name = 'Foster City Fury 14U' AND e.type = 'game' AND e.starts_at > ? ORDER BY e.starts_at LIMIT 1",
		now()
	);
	if (vbGame) {
		const lisa = await byEmail('coach.lisa');
		const req = await createSubRequest(lisa, vbGame.id, { spots: 1, position: 'Libero', note: 'Tournament day, need a sixth.' });
		// A family offers and someone on the team accepts.
		const fam = await get<{ email: string; player: string }>(
			`SELECT u.email, p.id player FROM users u JOIN players p ON p.household_id = u.household_id
			 WHERE u.email LIKE '%.%@demo.somossports.com' AND u.email NOT LIKE 'coach.%' AND u.email NOT LIKE 'ref.%' AND u.email NOT LIKE 'rec.%'
			 AND p.birthdate <= ? AND p.birthdate >= ?
			 AND NOT EXISTS (SELECT 1 FROM roster r JOIN teams t ON t.id = r.team_id WHERE r.player_id = p.id AND t.name = 'Foster City Fury 14U')
			 ORDER BY u.email LIMIT 1`,
			`${new Date().getUTCFullYear() - 12}-12-31`,
			`${new Date().getUTCFullYear() - 16}-01-01`
		);
		if (fam) {
			const offered = await offerSub(await byEmail(fam.email.split('@')[0]), req.id, { playerIds: [fam.player], message: 'She plays back row at school.' });
			await decideOffer(lisa, offered.offers[0].id, 'accept');
		}
	}

	// --- Payments, live score, forms, a public page, a player who subs ---
	await setPublic(admin, org.id, { public: true });
	await setDivisionFee(admin, u12g.id, 25000);
	const thunderId = await team('Bayside Thunder U12G');
	await createTeamCharge(dana, thunderId, { kind: 'dues', title: 'Spring dues', amountCents: 8500, dueAt: new Date(Date.now() + 10 * 86400_000).toISOString(), note: 'Covers field rental, refs and the end-of-season party.' });
	await createForm(dana, { teamId: thunderId }, { kind: 'waiver' });
	await createForm(dana, { teamId: thunderId }, { kind: 'medical' });
	const mia = (await get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Mia' AND last_name = 'Rivera'"))!.id;
	await setScore(dana, thunderNow.id, { period: '1st half' });
	await addStat(dana, thunderNow.id, { stat: 'goal', playerId: mia });
	await addStat(dana, thunderNow.id, { stat: 'shot', playerId: mia });
	await addSelfAsPlayer(marcus, { birthdate: '1988-03-12' });
	await setSubAvailability(marcus, { available: true, sports: ['basketball', 'soccer'], positions: 'Guard, midfield', city: 'San Mateo', maxMiles: 15 });
	await saveRoles(marcus, ['ref', 'player']);

	// --- Travel: a Surf Cup weekend in Del Mar with a trip posted, a college showcase with scouts ---
	const anaU = await byEmail('ana');
	// Ana's home, so "Travel" can tell a local game from a long drive (set directly: no lookup while seeding).
	await run("UPDATE users SET home_address = 'San Mateo, CA', home_lat = 37.563, home_lng = -122.3255 WHERE id = ?", anaU.id);
	const ava = (await get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Ava' AND last_name = 'Chen'"))!.id;
	const surf = await createEvent(dana, thunderId, { type: 'tournament', title: 'Surf Cup', homeAway: 'away', startsAt: opts.at(17, 16), endsAt: opts.at(18, 23), locationName: 'Surf Sports Park', address: '14989 Via de la Valle, Del Mar, CA 92014', notes: 'Group games Saturday, knockouts Sunday.' });
	await run('UPDATE events SET lat = 32.9726, lng = -117.2228, geocoded_at = ? WHERE id = ?', now(), surf.id);
	await createTrip(dana, thunderId, {
		title: 'Surf Cup weekend',
		notes: 'Pack both kits and a warm layer for the evening games. Curfew 9:30pm Saturday.',
		hotel: { name: 'Hilton San Diego Del Mar', address: '15575 Jimmy Durante Blvd, Del Mar, CA 92014', phone: '858-792-5200', checkIn: opts.at(16, 22), checkOut: opts.at(18, 18) },
		rooms: [
			{ name: 'Room 412', chaperone: 'Ana Rivera', playerIds: [mia, ava] },
			{ name: 'Room 414', chaperone: 'Wei Chen', playerIds: [] }
		],
		flights: [
			{ airline: 'Southwest', number: 'WN 2215', from: 'SFO', to: 'SAN', departsAt: opts.at(16, 17), arrivesAt: opts.at(16, 18, 35), everyone: true, notes: 'Meet at Terminal 1 check-in at 3:30pm.' },
			{ airline: 'Southwest', number: 'WN 1870', from: 'SAN', to: 'SFO', departsAt: opts.at(18, 20), arrivesAt: opts.at(18, 21, 30), everyone: true }
		],
		chaperones: [
			{ name: 'Ana Rivera', phone: '650-555-0101', role: 'Team parent' },
			{ name: 'Wei Chen', phone: '650-555-0172', role: 'Driver from the airport' }
		],
		eventIds: [surf.id]
	});
	const showcase = await createEvent(dana, thunderId, { type: 'expo', title: 'NorCal College ID Showcase', startsAt: opts.at(9, 16), endsAt: opts.at(9, 21), locationName: 'Santa Clara University, Stevens Stadium', address: '500 El Camino Real, Santa Clara, CA', notes: 'Bring your player profile: school, grad year and GPA.' });
	await addScout(dana, showcase.id, { name: 'Jamie Ortiz', organization: 'Stanford Women’s Soccer', title: 'Assistant coach', email: 'jortiz@stanford.example.edu', notes: 'Watching 2031–2032 grads.' });
	await addScout(dana, showcase.id, { name: 'Taylor Brooks', organization: 'UC Davis Women’s Soccer', title: 'Recruiting coordinator', email: 'tbrooks@ucdavis.example.edu' });
	await addScout(dana, showcase.id, { name: 'Chris Alvarez', organization: 'Mustang SC ECNL', title: 'Director of coaching' });
	await createEvent(dana, thunderId, { type: 'practice', title: 'Finishing session', startsAt: opts.at(3, 18), endsAt: opts.at(3, 19, 30), locationName: 'Bayside Park Field 3' });
	// Private profiles: Mia's parents share hers with Thunder; Leo shares his with Hawks.
	await updateProfile(anaU, mia, { school: 'Borel Middle School', gradDate: '2033-06', gpa: 3.9, phone: '650-555-0101', email: 'ana@demo.somossports.com', sharedTeamIds: [thunderId] });
	const leo = await byEmail('leo');
	await updateProfile(leo, leo.playerId!, { school: 'Hillsdale High School', gradDate: '2030-06', gpa: 3.72, email: 'leo@demo.somossports.com', phone: '650-555-0144', sharedTeamIds: [await team('Harbor Hawks U14B')] });

	// Seeded activity shouldn't show up as unread (except the ref request waiting for Olivia).
	await run("UPDATE notifications SET read_at = ? WHERE read_at IS NULL AND kind NOT IN ('ref_request')", now());
	return { org: org.name, admin: admin.email, refs: [marcus.email, olivia.email] };
}
