/**
 * A fuller demo community on top of the core demo families (seed.ts): about 45
 * households with common US names, more coaches, and teams across many sports,
 * each with a roster, a month of schedule, RSVPs, rides and chat.
 *
 * Everything comes from a fixed pseudo-random sequence, so every reseed gives
 * the same people. Every account uses the demo password; addresses are
 * first.last@demo.somossports.com (second guardians too).
 */
import { run, now, get } from '../src/lib/server/db.ts';
import { loadUser, type SessionUser } from '../src/lib/server/auth.ts';
import { signup } from '../src/lib/server/accounts.ts';
import { createTeam } from '../src/lib/server/teams.ts';
import { addPlayer, createHouseholdInvite } from '../src/lib/server/households.ts';
import { createEvent, setRsvp, offerRide, joinRide } from '../src/lib/server/events.ts';
import { sendMessage, listChannels } from '../src/lib/server/chat.ts';
import { requestToJoin } from '../src/lib/server/discover.ts';
import type { Team } from '../src/lib/types.ts';

type Gender = 'girl' | 'boy';
interface Kid { id: string; firstName: string; age: number; gender: Gender; household: number }
interface Home { guardians: SessionUser[]; kids: Kid[]; surname: string }
interface TeamSpec {
	coach: SessionUser;
	team: Team;
	sport: string;
	ages: [number, number];
	gender: Gender | 'coed';
	size: number;
	practice: { days: number[]; hour: number; minute?: number; length: number };
	game: { day: number; hour: number; length: number } | null;
	venue: { locationName: string; address: string };
	away: { locationName: string; address: string };
	opponents: string[];
}

// Deterministic randomness (mulberry32).
let state = 20261119;
const rand = () => {
	state = (state + 0x6d2b79f5) | 0;
	let t = Math.imul(state ^ (state >>> 15), 1 | state);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const chance = (p: number) => rand() < p;
const shuffle = <T>(xs: T[]) => xs.map((x) => [rand(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

const SURNAMES = [
	'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Martinez', 'Hernandez',
	'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin', 'Thompson',
	'White', 'Harris', 'Sanchez', 'Clark', 'Ramirez', 'Lewis', 'Robinson', 'Walker', 'Young', 'Allen',
	'King', 'Wright', 'Scott', 'Torres', 'Hill', 'Flores', 'Green', 'Adams', 'Nelson', 'Baker',
	'Hall', 'Campbell', 'Mitchell', 'Carter', 'Roberts', 'Phillips', 'Evans', 'Turner', 'Parker', 'Collins',
	'Edwards', 'Stewart', 'Morris', 'Murphy', 'Cook', 'Rogers', 'Morgan', 'Peterson', 'Reed', 'Bailey',
	'Bell', 'Gomez', 'Howard', 'Ward', 'Cox', 'Diaz', 'Richardson', 'Wood', 'Watson', 'Gray'
];
const MOMS = ['Jennifer', 'Jessica', 'Sarah', 'Ashley', 'Amanda', 'Emily', 'Stephanie', 'Melissa', 'Nicole', 'Elizabeth', 'Rachel', 'Lauren', 'Megan', 'Michelle', 'Heather', 'Maria', 'Laura', 'Rebecca', 'Kimberly', 'Christina'];
const DADS = ['Michael', 'Christopher', 'Matthew', 'Joshua', 'David', 'Daniel', 'James', 'Robert', 'John', 'Joseph', 'Andrew', 'Ryan', 'Brian', 'Kevin', 'Jason', 'Justin', 'Eric', 'Brandon', 'Jose', 'Anthony'];
const GIRLS = ['Olivia', 'Emma', 'Ava', 'Sophia', 'Isabella', 'Charlotte', 'Amelia', 'Harper', 'Evelyn', 'Abigail', 'Emily', 'Ella', 'Madison', 'Scarlett', 'Chloe', 'Grace', 'Lily', 'Zoe', 'Natalie', 'Hannah', 'Avery', 'Layla', 'Riley', 'Nora', 'Camila', 'Aubrey', 'Brooklyn', 'Claire', 'Lucy', 'Stella'];
const BOYS = ['Liam', 'Noah', 'Oliver', 'Elijah', 'James', 'William', 'Benjamin', 'Lucas', 'Henry', 'Alexander', 'Mason', 'Ethan', 'Jacob', 'Logan', 'Jackson', 'Aiden', 'Carter', 'Owen', 'Wyatt', 'Caleb', 'Ryan', 'Nathan', 'Dylan', 'Gabriel', 'Isaac', 'Luke', 'Hunter', 'Jayden', 'Cameron', 'Tyler'];
const COLORS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4d7c0f'];

const POSITIONS: Record<string, string[]> = {
	soccer: ['Forward', 'Midfield', 'Defense', 'Goalkeeper'],
	basketball: ['Guard', 'Forward', 'Center'],
	baseball: ['Pitcher', 'Catcher', 'Infield', 'Outfield'],
	softball: ['Pitcher', 'Catcher', 'Infield', 'Outfield'],
	volleyball: ['Setter', 'Outside hitter', 'Middle blocker', 'Libero'],
	'flag-football': ['Quarterback', 'Receiver', 'Rusher', 'Safety'],
	hockey: ['Forward', 'Defense', 'Goalie'],
	lacrosse: ['Attack', 'Midfield', 'Defense', 'Goalie'],
	swimming: ['Freestyle', 'Backstroke', 'Breaststroke', 'Butterfly'],
	track: ['Sprints', 'Distance', 'Jumps', 'Throws'],
	tennis: ['Singles', 'Doubles'],
	cheer: ['Flyer', 'Base', 'Back spot', 'Tumbler']
};

const PARENT_LINES = [
	'Thanks coach! See everyone Saturday.',
	'Can anyone give us a ride Thursday? Our car is in the shop.',
	'Where do we find the snack schedule?',
	'Great game today, so proud of these kids!',
	'We will be about 10 minutes late to practice.',
	'Does anyone have an extra pair of size 5 cleats?',
	'Happy to drive to the away game, I have 3 seats.',
	'Is practice still on if it rains?',
	'Picture day forms are due Friday, right?',
	'Thank you for organizing the end-of-season party!'
];
const COACH_LINES = [
	'Reminder: arrive 15 minutes early so we can warm up together.',
	'Nice work this week. Keep practicing at home, even 10 minutes a day helps.',
	'Please RSVP for Saturday so I can plan the lineup.',
	'Bring water and a snack. It will be warm this weekend.',
	'Uniforms are in. I will hand them out at practice.'
];

export async function seedCommunity(opts: {
	origin: string;
	password: string;
	signupDemo: (input: Parameters<typeof signup>[0]) => Promise<SessionUser>;
	coreTeams: { thunder: Team; sparks: Team; hawks: Team; listed: Team[] };
	coaches: { dana: SessionUser; sam: SessionUser; riley: SessionUser; priya: SessionUser };
	at: (dayOffset: number, hour: number, minute?: number) => string;
}) {
	const { signupDemo, at } = opts;
	const reload = async (u: SessionUser) => (await loadUser(u.id))!;
	const year = new Date().getUTCFullYear();
	const born = (age: number) => `${year - age}-${String(1 + Math.floor(rand() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rand() * 27)).padStart(2, '0')}`;
	const email = (first: string, last: string) => `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, '') + '@demo.somossports.com';

	// --- Households ---
	const homes: Home[] = [];
	const usedKidNames = new Set<string>();
	for (const [i, surname] of SURNAMES.entries()) {
		const mom = MOMS[i % MOMS.length];
		const dad = DADS[(i * 7) % DADS.length];
		const first = i % 3 === 2 ? { name: dad, other: mom } : { name: mom, other: dad };
		const g1 = await signupDemo({ name: `${first.name} ${surname}`, email: email(first.name, surname), password: opts.password, householdName: `${surname} family` });
		const guardians = [g1];
		// Most households have a second guardian with their own login.
		if (chance(0.6)) {
			const invite = await createHouseholdInvite(g1);
			guardians.push(await signupDemo({ name: `${first.other} ${surname}`, email: email(first.other, surname), password: opts.password, inviteCode: invite.code }));
		}
		const kids: Kid[] = [];
		const r = rand();
		const count = r < 0.25 ? 1 : r < 0.75 ? 2 : 3;
		for (let k = 0; k < count; k++) {
			const gender: Gender = chance(0.5) ? 'girl' : 'boy';
			let firstName = pick(gender === 'girl' ? GIRLS : BOYS);
			for (let tries = 0; usedKidNames.has(`${firstName} ${surname}`) && tries < 10; tries++) firstName = pick(gender === 'girl' ? GIRLS : BOYS);
			usedKidNames.add(`${firstName} ${surname}`);
			const age = 6 + Math.floor(rand() * 10); // 6–15
			const p = await addPlayer(g1, { firstName, lastName: surname, birthdate: born(age), color: COLORS[(i + k) % COLORS.length] });
			kids.push({ id: p.id, firstName, age, gender, household: homes.length });
		}
		homes.push({ guardians: await Promise.all(guardians.map(reload)), kids, surname });
	}

	// --- More coaches and teams ---
	const coach = async (first: string, last: string) =>
		reload(await signupDemo({ name: `${first} ${last}`, email: `coach.${first}@demo.somossports.com`.toLowerCase(), password: opts.password, householdName: `${last} family` }));
	const mike = await coach('Mike', 'Sullivan');
	const lisa = await coach('Lisa', 'Bennett');
	const jason = await coach('Jason', 'Kelly');
	const ashley = await coach('Ashley', 'Cooper');
	const tony = await coach('Tony', 'Russo');

	const place = (locationName: string, address: string) => ({ locationName, address });
	const fields = {
		bayside: place('Bayside Park Field 3', '1200 Shoreline Dr, San Mateo, CA'),
		central: place('Central Park Field A', '50 E 5th Ave, San Mateo, CA'),
		gym: place('Harbor Middle School Gym', '400 Harbor Blvd, Belmont, CA'),
		rec: place('Peninsula Rec Center', '2600 Ralston Ave, Belmont, CA'),
		diamond: place('Twin Pines Park Diamond 2', '10 Twin Pines Ln, Belmont, CA'),
		diamondAway: place('Burgess Park Field', '501 Laurel St, Menlo Park, CA'),
		pool: place('Bayside Aquatic Center', '2151 Gateway Dr, Foster City, CA'),
		poolAway: place('Burlingame Aquatic Center', '1 Mangini Way, Burlingame, CA'),
		track: place('Half Moon Bay High Track', '1 Lewis Foster Dr, Half Moon Bay, CA'),
		courts: place('Burlingame Tennis Courts', '850 Burlingame Ave, Burlingame, CA'),
		rink: place('Ice Center of San Mateo', '2202 Bridgepointe Pkwy, San Mateo, CA'),
		rinkAway: place('Sharks Ice San Jose', '1500 S 10th St, San Jose, CA'),
		cheerGym: place('Bay Area Cheer Gym', '1655 Rollins Rd, Burlingame, CA'),
		turf: place('Foster City Turf Field', '650 Shell Blvd, Foster City, CA'),
		vbGym: place('Foster City Rec Gym', '650 Shell Blvd, Foster City, CA')
	};
	const towns = ['Eagles', 'Hornets', 'Mustangs', 'Sharks', 'Panthers', 'Comets', 'Wildcats', 'Storm', 'Rockets', 'Bulldogs', 'Falcons', 'Tigers'];
	const opp = (n = 4) => shuffle([...towns]).slice(0, n);

	const newTeam = async (c: SessionUser, input: Parameters<typeof createTeam>[1]) => createTeam(c, { ...input, listed: input.listed ?? true });
	const [thunder, sparks, hawks] = [opts.coreTeams.thunder, opts.coreTeams.sparks, opts.coreTeams.hawks];
	const listed = Object.fromEntries(opts.coreTeams.listed.map((t) => [t.sport, t]));
	const specs: TeamSpec[] = [
		{ coach: opts.coaches.dana, team: thunder, sport: 'soccer', ages: [10, 12], gender: 'girl', size: 12, practice: { days: [], hour: 17, length: 90 }, game: null, venue: fields.bayside, away: fields.central, opponents: [] },
		{ coach: opts.coaches.dana, team: sparks, sport: 'soccer', ages: [7, 9], gender: 'girl', size: 10, practice: { days: [], hour: 16, length: 60 }, game: null, venue: fields.central, away: fields.bayside, opponents: [] },
		{ coach: opts.coaches.sam, team: hawks, sport: 'basketball', ages: [13, 14], gender: 'boy', size: 10, practice: { days: [], hour: 18, length: 90 }, game: null, venue: fields.gym, away: fields.rec, opponents: [] },
		{ coach: opts.coaches.priya, team: listed['volleyball'], sport: 'volleyball', ages: [10, 12], gender: 'girl', size: 10, practice: { days: [0], hour: 14, length: 90 }, game: { day: 6, hour: 11, length: 90 }, venue: fields.vbGym, away: fields.rec, opponents: opp() },
		{ coach: opts.coaches.priya, team: listed['flag-football'], sport: 'flag-football', ages: [7, 10], gender: 'coed', size: 12, practice: { days: [3], hour: 17, length: 60 }, game: { day: 6, hour: 9, length: 60 }, venue: fields.central, away: fields.turf, opponents: opp() },
		{ coach: opts.coaches.riley, team: listed['swimming'], sport: 'swimming', ages: [8, 14], gender: 'coed', size: 16, practice: { days: [1, 3, 5], hour: 16, length: 75 }, game: { day: 6, hour: 8, length: 240 }, venue: fields.pool, away: fields.poolAway, opponents: ['Burlingame Bears Invitational', 'Foster City Dual Meet', 'Peninsula Champs', 'Turkey Splash Meet'] },
		{ coach: opts.coaches.riley, team: listed['track'], sport: 'track', ages: [10, 14], gender: 'coed', size: 14, practice: { days: [2, 4], hour: 16, length: 90 }, game: { day: 6, hour: 9, length: 300 }, venue: fields.track, away: fields.track, opponents: ['Coastside Classic', 'Peninsula Relays', 'Bay Area Youth Meet', 'Winter Warm-up'] },
		{ coach: opts.coaches.riley, team: listed['tennis'], sport: 'tennis', ages: [9, 13], gender: 'coed', size: 8, practice: { days: [2, 4], hour: 16, minute: 30, length: 90 }, game: { day: 0, hour: 10, length: 180 }, venue: fields.courts, away: fields.courts, opponents: opp() },
		{ coach: opts.coaches.sam, team: listed['baseball'], sport: 'baseball', ages: [10, 12], gender: 'coed', size: 12, practice: { days: [2, 4], hour: 17, length: 90 }, game: { day: 6, hour: 10, length: 120 }, venue: fields.diamond, away: fields.diamondAway, opponents: opp() },
		{ coach: mike, team: await newTeam(mike, { name: 'San Mateo Strikers U10B', sport: 'soccer', season: 'Fall 2026', ageGroup: 'U10', color: '#0369a1', level: 'rec', gender: 'boys', city: 'San Mateo', about: 'Rec soccer for 8–10 year olds. Saturday games, one weeknight practice.' }), sport: 'soccer', ages: [8, 10], gender: 'boy', size: 12, practice: { days: [3], hour: 17, length: 75 }, game: { day: 6, hour: 11, length: 60 }, venue: fields.bayside, away: fields.central, opponents: opp() },
		{ coach: mike, team: await newTeam(mike, { name: 'Peninsula Lightning U13B', sport: 'basketball', season: 'Winter 2026', ageGroup: 'U13', color: '#c2410c', level: 'club', gender: 'boys', city: 'Belmont', about: 'Travel basketball. Tryouts held; a couple of spots open mid-season.', recruiting: false }), sport: 'basketball', ages: [11, 13], gender: 'boy', size: 10, practice: { days: [1, 3], hour: 18, length: 90 }, game: { day: 0, hour: 13, length: 90 }, venue: fields.rec, away: fields.gym, opponents: opp() },
		{ coach: lisa, team: await newTeam(lisa, { name: 'Foster City Fury 14U', sport: 'volleyball', season: 'Winter 2026', ageGroup: '14U', color: '#be185d', level: 'club', gender: 'girls', city: 'Foster City', about: 'Club volleyball with weekend tournaments around the Bay.' }), sport: 'volleyball', ages: [13, 15], gender: 'girl', size: 10, practice: { days: [2, 4], hour: 18, length: 120 }, game: { day: 6, hour: 8, length: 360 }, venue: fields.vbGym, away: fields.rec, opponents: ['NorCal Power League', 'Bay Classic', 'Fury Invitational', 'Holiday Bash'] },
		{ coach: lisa, team: await newTeam(lisa, { name: 'Belmont Blaze 12U', sport: 'softball', season: 'Spring 2027', ageGroup: '12U', color: '#d97706', level: 'rec', gender: 'girls', city: 'Belmont', about: 'Rec fastpitch. Everyone bats, everyone plays the field.' }), sport: 'softball', ages: [9, 12], gender: 'girl', size: 12, practice: { days: [1, 3], hour: 17, length: 90 }, game: { day: 6, hour: 12, length: 120 }, venue: fields.diamond, away: fields.diamondAway, opponents: opp() },
		{ coach: jason, team: await newTeam(jason, { name: 'Bay Ice Hawks 12U', sport: 'hockey', season: 'Winter 2026', ageGroup: '12U', color: '#1e3a8a', level: 'club', gender: 'coed', city: 'San Mateo', about: 'Youth ice hockey. Ice times are early; carpools help.' }), sport: 'hockey', ages: [10, 12], gender: 'coed', size: 12, practice: { days: [2, 5], hour: 6, length: 60 }, game: { day: 0, hour: 9, length: 75 }, venue: fields.rink, away: fields.rinkAway, opponents: opp() },
		{ coach: jason, team: await newTeam(jason, { name: 'Coastside Lacrosse 14U', sport: 'lacrosse', season: 'Spring 2027', ageGroup: '14U', color: '#15803d', level: 'club', gender: 'boys', city: 'Half Moon Bay', about: 'Boys lacrosse, no experience needed. Loaner gear available.' }), sport: 'lacrosse', ages: [12, 15], gender: 'boy', size: 12, practice: { days: [2, 4], hour: 17, length: 90 }, game: { day: 6, hour: 10, length: 90 }, venue: fields.turf, away: fields.track, opponents: opp() },
		{ coach: ashley, team: await newTeam(ashley, { name: 'Bayside Sparkle Cheer', sport: 'cheer', season: 'Fall 2026', ageGroup: '6–12', color: '#db2777', level: 'rec', gender: 'coed', city: 'Burlingame', about: 'Rec cheer and tumbling. Two showcases a season.' }), sport: 'cheer', ages: [6, 12], gender: 'coed', size: 14, practice: { days: [1, 4], hour: 16, length: 75 }, game: { day: 6, hour: 13, length: 120 }, venue: fields.cheerGym, away: fields.cheerGym, opponents: ['Fall Showcase', 'Holiday Spirit Comp', 'Bay Cheer Classic', 'Winter Showcase'] },
		{ coach: tony, team: await newTeam(tony, { name: 'Belmont Bolts 8U', sport: 'baseball', season: 'Spring 2027', ageGroup: '8U', color: '#7c3aed', level: 'rec', gender: 'coed', city: 'Belmont', about: 'Coach-pitch baseball for first-timers.', listed: false }), sport: 'baseball', ages: [6, 8], gender: 'coed', size: 10, practice: { days: [3], hour: 17, length: 60 }, game: { day: 6, hour: 9, length: 90 }, venue: fields.diamond, away: fields.diamondAway, opponents: opp() }
	];

	// --- Schedules first (only staff hear about new events), then rosters ---
	const nextDay = (dow: number) => ((dow - new Date().getUTCDay() + 7) % 7) || 7;
	const teamEvents = new Map<string, string[]>();
	for (const s of specs) {
		const ids: string[] = [];
		const coachU = await reload(s.coach);
		for (let w = 0; w < 4; w++) {
			for (const d of s.practice.days) {
				const day = nextDay(d) + w * 7;
				const start = at(day, s.practice.hour, s.practice.minute ?? 0);
				ids.push((await createEvent(coachU, s.team.id, { type: 'practice', startsAt: start, endsAt: new Date(Date.parse(start) + s.practice.length * 60000).toISOString(), ...s.venue })).id);
			}
			if (s.game) {
				const day = nextDay(s.game.day) + w * 7;
				const start = at(day, s.game.hour);
				const home = w % 2 === 0;
				const solo = ['swimming', 'track', 'cheer'].includes(s.sport) || s.opponents[w].includes(' ');
				ids.push((await createEvent(coachU, s.team.id, {
					type: 'game',
					...(solo ? { title: s.opponents[w] } : { opponent: s.opponents[w], homeAway: home ? 'home' : 'away' }),
					startsAt: start,
					endsAt: new Date(Date.parse(start) + s.game.length * 60000).toISOString(),
					arriveAt: new Date(Date.parse(start) - 30 * 60000).toISOString(),
					...(home ? s.venue : s.away)
				})).id);
			}
		}
		teamEvents.set(s.team.id, ids);
	}

	// --- Rosters: kids of the right age (and, for girls' or boys' teams, the right team) ---
	const allKids = homes.flatMap((h) => h.kids);
	const teamsOf = new Map<string, number>();
	const rostered = new Map<string, Kid[]>(specs.map((s) => [s.team.id, []]));
	const room = new Map<string, number>();
	for (const s of specs) {
		const already = Number((await get<{ n: number }>('SELECT COUNT(*) n FROM roster WHERE team_id = ?', s.team.id))!.n);
		room.set(s.team.id, Math.max(0, s.size - already));
	}
	const fits = (s: TeamSpec, k: Kid) =>
		k.age >= s.ages[0] && k.age <= s.ages[1] && (s.gender === 'coed' || k.gender === s.gender) && !rostered.get(s.team.id)!.includes(k) && (teamsOf.get(k.id) ?? 0) < 3;
	// Round-robin, one kid per team per pass, preferring kids on the fewest teams, so every roster fills.
	for (let added = true; added; ) {
		added = false;
		for (const s of shuffle([...specs])) {
			if (!room.get(s.team.id)) continue;
			const k = shuffle(allKids.filter((x) => fits(s, x))).sort((a, b) => (teamsOf.get(a.id) ?? 0) - (teamsOf.get(b.id) ?? 0))[0];
			if (!k) continue;
			rostered.get(s.team.id)!.push(k);
			teamsOf.set(k.id, (teamsOf.get(k.id) ?? 0) + 1);
			room.set(s.team.id, room.get(s.team.id)! - 1);
			added = true;
		}
	}
	for (const s of specs) {
		const taken = new Set((await get<{ j: string | null }>("SELECT string_agg(jersey, ',') j FROM roster WHERE team_id = ?", s.team.id))?.j?.split(',') ?? []);
		const free = shuffle(Array.from({ length: 40 }, (_, i) => String(i + 1))).filter((j) => !taken.has(j));
		for (const [i, k] of rostered.get(s.team.id)!.entries()) {
			const positions = POSITIONS[s.sport];
			await run(
				'INSERT INTO roster (team_id, player_id, jersey, position, joined_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
				s.team.id,
				k.id,
				['swimming', 'track', 'tennis', 'cheer'].includes(s.sport) ? null : free[i],
				positions ? pick(positions) : null,
				now()
			);
		}
	}

	// --- RSVPs, rides and chat ---
	const guardianOf = (k: Kid) => homes[k.household].guardians;
	for (const s of specs) {
		const kids = rostered.get(s.team.id) ?? [];
		const events = (teamEvents.get(s.team.id) ?? []).slice(0, 4); // the next couple of weeks
		for (const eventId of events) {
			for (const k of kids) {
				const r = rand();
				if (r < 0.25) continue; // hasn't answered yet
				const status = r < 0.85 ? 'yes' : r < 0.93 ? 'maybe' : 'no';
				const note = status === 'no' ? pick(['Out of town', 'Birthday party', 'Feeling sick', 'Family trip']) : status === 'maybe' ? pick(['Might be late', 'Depends on homework', null]) : null;
				await setRsvp(pick(guardianOf(k)), eventId, k.id, status, note);
			}
			// Someone offers a ride and a couple of kids take it.
			if (kids.length >= 3 && chance(0.6)) {
				const [driverKid, ...others] = shuffle([...kids]);
				const driver = guardianOf(driverKid)[0];
				const ride = await offerRide(driver, eventId, { direction: pick(['to', 'from', 'both'] as const), seats: 3, note: pick(['Leaving from Hillsdale', 'Leaving from downtown', 'Can pick up on the way', null]), playerIds: [driverKid.id] });
				for (const k of others.slice(0, Math.floor(rand() * 3))) {
					await joinRide(guardianOf(k)[0], ride.rides[0].id, k.id).catch(() => {});
				}
			}
		}
		// Chat: coach announcements and team chat, parents talking in the parents room.
		const coachU = await reload(s.coach);
		const rooms = await listChannels(coachU);
		const room = (kind: string) => rooms.find((c) => c.teamId === s.team.id && c.kind === kind);
		const ann = room('announcements');
		const teamRoom = room('team');
		const parents = room('parents');
		if (ann) await sendMessage(coachU, ann.id, `Welcome to ${s.team.name}! ${pick(COACH_LINES)}`);
		if (teamRoom) await sendMessage(coachU, teamRoom.id, pick(COACH_LINES));
		if (parents) {
			for (const k of shuffle([...kids]).slice(0, 4)) await sendMessage(pick(guardianOf(k)), parents.id, pick(PARENT_LINES));
		}
	}

	// --- A few families asking to join listed teams, so coaches have requests to answer ---
	const open = specs.filter((s) => s.team.id !== thunder.id);
	for (const s of shuffle(open).slice(0, 5)) {
		const k = allKids.find((x) => x.age >= s.ages[0] && x.age <= s.ages[1] && (s.gender === 'coed' || x.gender === s.gender) && !(rostered.get(s.team.id) ?? []).includes(x) && (teamsOf.get(x.id) ?? 0) === 0);
		if (!k) continue;
		const t = await get<{ listed: number; recruiting: number }>('SELECT listed, recruiting FROM teams WHERE id = ?', s.team.id);
		if (!t?.listed || !t.recruiting) continue;
		await requestToJoin(guardianOf(k)[0], s.team.id, { playerIds: [k.id], message: pick(['New to the area and looking for a team.', `${k.firstName} played last season and loved it.`, 'Is there still room this season?', null]) });
		teamsOf.set(k.id, 1);
	}

	// Seeded activity shouldn't show up as unread.
	await run('UPDATE notifications SET read_at = ? WHERE read_at IS NULL', now());
	await run(
		`INSERT INTO channel_reads (channel_id, user_id, last_read_seq)
		 SELECT m.channel_id, u.id, MAX(m.seq) FROM messages m CROSS JOIN users u
		 WHERE u.email ILIKE '%@demo.somossports.com' AND u.email NOT IN ('ana@demo.somossports.com','marco@demo.somossports.com','leo@demo.somossports.com','coach.dana@demo.somossports.com','coach.sam@demo.somossports.com','wei@demo.somossports.com')
		 GROUP BY m.channel_id, u.id
		 ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_seq = EXCLUDED.last_read_seq`
	);

	return {
		households: homes.length,
		accounts: homes.reduce((n, h) => n + h.guardians.length, 0),
		kids: allKids.length,
		teams: specs.length,
		sampleParents: homes.slice(0, 6).map((h) => h.guardians[0].email),
		coaches: [mike, lisa, jason, ashley, tony].map((c) => c.email)
	};
}
