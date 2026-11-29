/**
 * Demo data: the Rivera family (two guardians, three kids on three teams),
 * two other families, two coaches and a club director.
 *
 *   npm run seed     # replaces the local development database (data/pglite)
 *
 * Against a real Postgres (DATABASE_URL set) it wipes the database first, so
 * it refuses unless SEED_RESET_DATABASE=yes, and never runs in production.
 * Every demo account uses the password below.
 */
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { resetDb, closeDb, remigrate, run, now } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail as listUserByEmail, type SessionUser } from '../src/lib/server/auth.ts';
import { signup } from '../src/lib/server/accounts.ts';
import { createTeam, updateTeam, acceptInvite, createClub, addClubRole } from '../src/lib/server/teams.ts';
import { requestToJoin } from '../src/lib/server/discover.ts';
import { seedCommunity } from './community.ts';
import { seedLeagues } from './leagues.ts';
import { seedOps } from './ops.ts';
import { seedShowcase } from './showcase.ts';
import { devToolsOn } from '../src/lib/server/devtools.ts';
import { outbox } from '../src/lib/server/email.ts';
import { addPlayer, createPlayerLogin, createHouseholdInvite } from '../src/lib/server/households.ts';
import { createEvent, setRsvp, offerRide, joinRide } from '../src/lib/server/events.ts';
import { createDirect, sendMessage, listChannels } from '../src/lib/server/chat.ts';
import { createFeed } from '../src/lib/server/calendar.ts';

export const DEMO_PASSWORD = 'somossports-demo';
// Links in demo emails point at the server being seeded (siliwafer.dev), else local dev.
const ORIGIN = process.env.PUBLIC_BASE_URL?.replace(/\/$/, '') || 'http://localhost:5173';

async function wipe(target: ':memory:' | 'default' | 'in-place') {
	if (target === 'in-place') {
		// From the running server's /dev page: keep the connection open so live chat keeps working.
		// Deployed, only where dev tools are switched on (never somossports.com).
		if (process.env.NODE_ENV === 'production' && !devToolsOn()) throw new Error('Refusing to reset in production');
		await run('DROP SCHEMA public CASCADE');
		await run('CREATE SCHEMA public');
		return remigrate();
	}
	if (target === ':memory:' && !process.env.DATABASE_URL) return resetDb(':memory:');
	if (process.env.DATABASE_URL) {
		if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed in production');
		if (process.env.SEED_RESET_DATABASE !== 'yes') throw new Error('DATABASE_URL is set: run with SEED_RESET_DATABASE=yes to wipe it and load demo data');
		await resetDb('default');
		await run('DROP SCHEMA public CASCADE');
		await run('CREATE SCHEMA public');
		await closeDb();
		return resetDb('default');
	}
	await closeDb();
	rmSync(process.env.SOMOSSPORTS_PGLITE ?? resolve('data/pglite'), { recursive: true, force: true });
	return resetDb('default');
}

export async function seed(target: ':memory:' | 'default' | 'in-place' = 'default') {
	await wipe(target);
	// Payments run in test mode while seeding: no Stripe calls, even where Stripe is set up.
	process.env.SOMOSSPORTS_SEEDING = 'yes';
	try {
		return await seedAll();
	} finally {
		delete process.env.SOMOSSPORTS_SEEDING;
	}
}

async function seedAll() {

	const reload = async (u: SessionUser) => (await loadUser(u.id))!;
	const yearsAgo = (y: number, m = 3, d = 14) => {
		const t = new Date();
		return `${t.getUTCFullYear() - y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
	};
	const signupDemo = async (input: Parameters<typeof signup>[0]) => {
		const u = await signup(input, ORIGIN);
		// Demo addresses count as verified.
		await run('UPDATE users SET email_verified_at = ? WHERE id = ?', now(), u.id);
		return (await loadUser(u.id))!;
	};

	// --- People ---
	const ana = await signupDemo({ name: 'Ana Rivera', email: 'ana@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Rivera family' });
	const invite = await createHouseholdInvite(ana);
	const marco = await signupDemo({ name: 'Marco Rivera', email: 'marco@demo.somossports.com', password: DEMO_PASSWORD, inviteCode: invite.code });

	const mia = await addPlayer(ana, { firstName: 'Mia', lastName: 'Rivera', birthdate: yearsAgo(11, 2, 3), color: '#e11d48' });
	const leo = await addPlayer(ana, { firstName: 'Leo', lastName: 'Rivera', birthdate: yearsAgo(14, 6, 21), color: '#2563eb' });
	const sofia = await addPlayer(marco, { firstName: 'Sofia', lastName: 'Rivera', birthdate: yearsAgo(8, 9, 9), color: '#16a34a' });
	await createPlayerLogin(ana, leo.id, { email: 'leo@demo.somossports.com', password: DEMO_PASSWORD }, ORIGIN);

	const dana = await signupDemo({ name: 'Dana Brooks', email: 'coach.dana@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Brooks family' });
	const sam = await signupDemo({ name: 'Sam Patel', email: 'coach.sam@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Patel family' });
	const jordan = await signupDemo({ name: 'Jordan Lee', email: 'director@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Lee family' });

	const wei = await signupDemo({ name: 'Wei Chen', email: 'wei@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Chen family' });
	const ava = await addPlayer(wei, { firstName: 'Ava', lastName: 'Chen', birthdate: yearsAgo(11, 5, 30) });
	const ngozi = await signupDemo({ name: 'Ngozi Okafor', email: 'ngozi@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Okafor family' });
	const jayden = await addPlayer(ngozi, { firstName: 'Jayden', lastName: 'Okafor', birthdate: yearsAgo(14, 1, 12) });

	// --- Club and teams ---
	const club = await createClub(jordan, 'Bayside Youth Sports');
	await addClubRole(jordan, club.id, 'director@demo.somossports.com', 'director');

	const thunder = await createTeam(jordan, { name: 'Bayside Thunder U12G', sport: 'soccer', season: 'Fall 2026', ageGroup: 'U12', color: '#0f766e', clubId: club.id });
	const sparks = await createTeam(jordan, { name: 'Bayside Sparks U9G', sport: 'soccer', season: 'Fall 2026', ageGroup: 'U9', color: '#c2410c', clubId: club.id });
	const hawks = await createTeam(sam, { name: 'Harbor Hawks U14B', sport: 'basketball', season: 'Winter 2026', ageGroup: 'U14', color: '#1d4ed8' });

	// Dana coaches Thunder and Sparks; Jordan steps back to director.
	await acceptInvite(dana, thunder.staffInviteCode!);
	await acceptInvite(dana, sparks.staffInviteCode!);
	await run('DELETE FROM team_staff WHERE user_id = ?', jordan.id);

	// Families join with the team codes.
	await acceptInvite(ana, thunder.familyInviteCode!, [mia.id]);
	await acceptInvite(marco, sparks.familyInviteCode!, [sofia.id]);
	await acceptInvite(ana, hawks.familyInviteCode!, [leo.id]);
	await acceptInvite(wei, thunder.familyInviteCode!, [ava.id]);
	await acceptInvite(ngozi, hawks.familyInviteCode!, [jayden.id]);
	await run("UPDATE roster SET jersey = '7', position = 'Midfield' WHERE player_id = ?", mia.id);
	await run("UPDATE roster SET jersey = '23', position = 'Guard' WHERE player_id = ?", leo.id);
	await run("UPDATE roster SET jersey = '4' WHERE player_id = ?", sofia.id);
	await run("UPDATE roster SET jersey = '10' WHERE player_id = ?", ava.id);
	await run("UPDATE roster SET jersey = '11' WHERE player_id = ?", jayden.id);

	// --- Discover: the three demo teams are listed, plus teams in other sports nearby ---
	await updateTeam(jordan, thunder.id, { listed: true, recruiting: true, level: 'club', gender: 'girls', city: 'San Mateo', about: 'Competitive U12 girls side. Tryouts in spring; mid-season spots when they open.' });
	await updateTeam(jordan, sparks.id, { listed: true, recruiting: true, level: 'rec', gender: 'girls', city: 'San Mateo', about: 'Rec soccer for first-timers. Everyone plays, no tryouts.' });
	await updateTeam(sam, hawks.id, { listed: true, recruiting: false, level: 'rec', gender: 'boys', city: 'Belmont', about: 'Rec league basketball, Saturday games. Full for this season.' });
	const riley = await signupDemo({ name: 'Riley Nguyen', email: 'coach.riley@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Nguyen family' });
	const priya = await signupDemo({ name: 'Priya Shah', email: 'coach.priya@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Shah family' });
	const others: [SessionUser, Parameters<typeof createTeam>[1]][] = [
		[riley, { name: 'Bayside Barracudas', sport: 'swimming', season: 'Year-round', ageGroup: '8–14', color: '#0369a1', listed: true, level: 'club', gender: 'coed', city: 'San Mateo', about: 'Year-round swim club. Practices at the Bayside Aquatic Center, meets most months.' }],
		[riley, { name: 'Coastside Track & Field', sport: 'track', season: 'Spring 2027', ageGroup: '10–14', color: '#b91c1c', listed: true, level: 'club', gender: 'coed', city: 'Half Moon Bay', about: 'Sprints, distance, jumps and throws. Beginners welcome.' }],
		[priya, { name: 'Peninsula Volleyball 12U', sport: 'volleyball', season: 'Winter 2026', ageGroup: 'U12', color: '#7e22ce', listed: true, level: 'rec', gender: 'girls', city: 'Foster City', about: 'Learn to play: passing, serving, rotations. Sunday afternoons.' }],
		[priya, { name: 'San Mateo Flag Football 10U', sport: 'flag-football', season: 'Fall 2026', ageGroup: 'U10', color: '#15803d', listed: true, level: 'rec', gender: 'coed', city: 'San Mateo', about: 'Non-contact football. Games Saturday mornings at Central Park.' }],
		[sam, { name: 'Belmont Little League Majors', sport: 'baseball', season: 'Spring 2027', ageGroup: '10–12', color: '#c2410c', listed: true, level: 'rec', gender: 'coed', city: 'Belmont', about: 'Evaluations in January. Every player gets at-bats.' }],
		[riley, { name: 'Bay Junior Tennis', sport: 'tennis', season: 'Fall 2026', ageGroup: '9–13', color: '#be185d', listed: true, level: 'club', gender: 'coed', city: 'Burlingame', about: 'Clinics twice a week and a team match on weekends.' }]
	];
	const listedTeams = [];
	for (const [coach, input] of others) listedTeams.push(await createTeam(await reload(coach), input));
	// A family new to the area has asked to join Thunder, so Coach Dana has a request to answer.
	const kim = await signupDemo({ name: 'Grace Kim', email: 'grace@demo.somossports.com', password: DEMO_PASSWORD, householdName: 'Kim family' });
	const lily = await addPlayer(kim, { firstName: 'Lily', lastName: 'Kim', birthdate: yearsAgo(11, 8, 2) });
	await requestToJoin(await reload(kim), thunder.id, { playerIds: [lily.id], message: 'Lily played two years of rec and wants to try a club team. We just moved to San Mateo.' });

	// --- Schedule, relative to today (local Pacific-ish times expressed in UTC) ---
	// A local time in the demo teams' zone (US Pacific), `dayOffset` days from today, correct across daylight saving.
	const at = (dayOffset: number, hour: number, minute = 0) => {
		const d = new Date();
		d.setUTCHours(12, 0, 0, 0);
		d.setUTCDate(d.getUTCDate() + dayOffset);
		const guess = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour, minute);
		const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
		const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - guess;
		return new Date(guess - offset).toISOString();
	};
	const nextSaturday = ((6 - new Date().getUTCDay() + 7) % 7) || 7;
	const nextTuesday = ((2 - new Date().getUTCDay() + 7) % 7) || 7;

	const danaU = await reload(dana);
	const samU = await reload(sam);

	const fields = {
		bayside: { locationName: 'Bayside Park Field 3', address: '1200 Shoreline Dr, San Mateo, CA' },
		central: { locationName: 'Central Park Field A', address: '50 E 5th Ave, San Mateo, CA' },
		gym: { locationName: 'Harbor Middle School Gym', address: '400 Harbor Blvd, Belmont, CA' },
		awayGym: { locationName: 'Peninsula Rec Center', address: '2600 Ralston Ave, Belmont, CA' }
	};

	const events: { id: string; who: 'thunder' | 'sparks' | 'hawks' }[] = [];
	for (let w = 0; w < 4; w++) {
		const tue = nextTuesday + w * 7;
		const sat = nextSaturday + w * 7;
		events.push({ who: 'thunder', id: (await createEvent(danaU, thunder.id, { type: 'practice', startsAt: at(tue, 17, 30), endsAt: at(tue, 19), arriveAt: at(tue, 17, 15), ...fields.bayside, notes: 'Bring water and shin guards' })).id });
		events.push({ who: 'sparks', id: (await createEvent(danaU, sparks.id, { type: 'practice', startsAt: at(tue + 1, 16, 30), endsAt: at(tue + 1, 17, 30), ...fields.central })).id });
		events.push({ who: 'hawks', id: (await createEvent(samU, hawks.id, { type: 'practice', startsAt: at(tue + 2, 18), endsAt: at(tue + 2, 19, 30), arriveAt: at(tue + 2, 17, 45), ...fields.gym })).id });
		const opponents = ['Eagles', 'Strikers', 'Lightning', 'Rapids'];
		events.push({ who: 'thunder', id: (await createEvent(danaU, thunder.id, { type: 'game', opponent: opponents[w], homeAway: w % 2 ? 'home' : 'away', startsAt: at(sat, 9), endsAt: at(sat, 10, 30), arriveAt: at(sat, 8, 15), ...(w % 2 ? fields.bayside : fields.central), notes: w % 2 ? 'Home: teal jerseys' : 'Away: white jersey' })).id });
		// Sofia's game overlaps Mia's on purpose: the family calendar flags it.
		events.push({ who: 'sparks', id: (await createEvent(danaU, sparks.id, { type: 'game', opponent: ['Comets', 'Dolphins', 'Bees', 'Stars'][w], homeAway: 'home', startsAt: at(sat, 9, 30), endsAt: at(sat, 10, 30), arriveAt: at(sat, 9), ...fields.bayside })).id });
		events.push({ who: 'hawks', id: (await createEvent(samU, hawks.id, { type: 'game', opponent: ['Wolves', 'Titans', 'Knights', 'Falcons'][w], homeAway: w % 2 ? 'away' : 'home', startsAt: at(sat, 13), endsAt: at(sat, 14, 30), arriveAt: at(sat, 12, 30), ...(w % 2 ? fields.awayGym : fields.gym) })).id });
	}
	await createEvent(danaU, thunder.id, { type: 'tournament', title: 'Turkey Bowl Cup', startsAt: at(nextSaturday + 14, 8), endsAt: at(nextSaturday + 15, 16), arriveAt: at(nextSaturday + 14, 7, 15), locationName: 'Twin Pines Sports Complex', address: '10 Twin Pines Ln, Belmont, CA', notes: 'Two-day tournament. Schedule TBA.' });
	await createEvent(samU, hawks.id, { type: 'event', title: 'Team pizza night', startsAt: at(nextSaturday + 6, 18), endsAt: at(nextSaturday + 6, 20), locationName: "Tony's Pizza", address: '88 Main St, Belmont, CA' });

	// RSVPs and rides
	const anaU = await reload(ana);
	const marcoU = await reload(marco);
	const weiU = await reload(wei);
	const leoRow = (await listUserByEmail('leo@demo.somossports.com'))!;
	await run('UPDATE users SET email_verified_at = ? WHERE id = ?', now(), leoRow.id);
	const leoU = (await loadUser(leoRow.id))!;
	const first = (who: string) => events.filter((e) => e.who === who);
	await setRsvp(anaU, first('thunder')[0].id, mia.id, 'yes');
	await setRsvp(anaU, first('thunder')[1].id, mia.id, 'yes');
	await setRsvp(weiU, first('thunder')[1].id, ava.id, 'maybe', 'Might be late, coming from piano');
	await setRsvp(marcoU, first('sparks')[1].id, sofia.id, 'yes');
	await setRsvp(leoU, first('hawks')[0].id, leo.id, 'yes');
	await setRsvp(leoU, first('hawks')[1].id, leo.id, 'yes');
	const ride = await offerRide(weiU, first('thunder')[1].id, { direction: 'both', seats: 3, note: 'Leaving from Hillsdale at 8:00' });
	await joinRide(anaU, ride.rides[0].id, mia.id);
	await offerRide(marcoU, first('sparks')[1].id, { direction: 'to', seats: 1, playerIds: [sofia.id] });

	// Chat
	const chan = async (u: SessionUser, teamName: string, kind: string) => (await listChannels(u)).find((c) => c.teamName === teamName && c.kind === kind)!;
	await sendMessage(danaU, (await chan(danaU, 'Bayside Thunder U12G', 'announcements')).id, 'Welcome to the fall season! Pictures are next Saturday before the game. Arrive 15 minutes early.');
	await sendMessage(danaU, (await chan(danaU, 'Bayside Thunder U12G', 'team')).id, 'Great energy at practice today, Thunder. Keep working on first touch at home.');
	await sendMessage(anaU, (await chan(anaU, 'Bayside Thunder U12G', 'parents')).id, 'Anyone want to split snack duty for Saturday? I can bring orange slices.');
	await sendMessage(weiU, (await chan(weiU, 'Bayside Thunder U12G', 'parents')).id, "I'll bring water bottles!");
	await sendMessage(samU, (await chan(samU, 'Harbor Hawks U14B', 'team')).id, 'Film session before practice Thursday. Bring your notebooks.');
	await sendMessage(leoU, (await chan(leoU, 'Harbor Hawks U14B', 'team')).id, "I'll be there coach");
	// Coach → teen DM: Ana and Marco are copied automatically.
	const dm = await createDirect(samU, [leoU.id]);
	await sendMessage(samU, dm.id, 'Leo, nice work on defense Saturday. Can you lead warmups this week?');
	await sendMessage(leoU, dm.id, 'Yes! Thanks coach');

	await createFeed(anaU, 'http://localhost:5173', { scope: 'household' });
	await run('UPDATE notifications SET read_at = ? WHERE created_at < ?', now(), now());

	// --- The wider community: dozens of families, more coaches, teams in many sports ---
	const community = await seedCommunity({
		origin: ORIGIN,
		password: DEMO_PASSWORD,
		signupDemo,
		coreTeams: { thunder, sparks, hawks, listed: listedTeams },
		coaches: { dana: danaU, sam: samU, riley: await reload(riley), priya: await reload(priya) },
		at
	});

	const leagues = await seedLeagues({ password: DEMO_PASSWORD, signupDemo, at });
	const ops = await seedOps({ password: DEMO_PASSWORD, signupDemo });
	// Demo accounts skip the "what brings you here" question (a new sign-up still gets it).
	await run('UPDATE users SET onboarded_at = ? WHERE onboarded_at IS NULL', new Date().toISOString());
	const showcase = await seedShowcase({ password: DEMO_PASSWORD, origin: ORIGIN, signupDemo, at });
	// The demo emails sent while seeding aren't news.
	outbox.length = 0;

	return { password: DEMO_PASSWORD, community, leagues, ops, showcase };
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const started = Date.now();
	const { community, leagues, ops } = await seed();
	await closeDb();
	console.log(process.env.DATABASE_URL ? 'Seeded the DATABASE_URL database' : 'Seeded data/pglite', `in ${((Date.now() - started) / 1000).toFixed(1)}s`);
	console.log(`Demo accounts (password "${DEMO_PASSWORD}"):`);
	for (const e of ['ana', 'marco', 'leo', 'coach.dana', 'coach.sam', 'coach.riley', 'coach.priya', 'director', 'wei', 'ngozi', 'grace'])
		console.log(`  ${e}@demo.somossports.com`);
	for (const e of community.coaches) console.log(`  ${e}`);
	console.log(`Plus ${community.households} more households (${community.accounts} parent logins, ${community.kids} kids) on ${community.teams} teams, e.g.:`);
	for (const e of community.sampleParents) console.log(`  ${e}`);
	console.log(`${leagues.org} (organization admin): ${leagues.admin}`);
	console.log(`Refs: ${leagues.refs.join(', ')}`);
	console.log(`Somos Sports staff console (/ops): ${ops.staff.join(', ')}`);
}
