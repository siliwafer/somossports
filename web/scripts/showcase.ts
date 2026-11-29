/**
 * More kinds of accounts and data for demos, on top of seed.ts, community.ts, leagues.ts and ops.ts:
 *
 *  - Staff of every kind: a team manager (Thunder), club registrar, treasurer and scheduler (Bayside),
 *    league scheduler, ref coordinator, ticketing and gate scanner (San Mateo Parks & Rec), and a
 *    high-school athletic director running ticketed home games.
 *  - Families of every shape: an 8-year-old with a parent-approved login (COPPA consent), a grandparent
 *    as second guardian, a parent whose kid is a free agent, a fan who only buys tickets, and a brand-new
 *    sign-up who hasn't been through the welcome questions.
 *  - Schedule: a rained-out practice, past games with final scores and stats.
 *  - Money: dues paid in cash and by card, still due, overdue, and a refunded line.
 *  - Forms: a team waiver some families signed and others haven't, a signed medical form.
 *  - Tickets: Aragon High's homecoming game tonight with sold orders and some fans already scanned
 *    in at the gate, and seats sold for the Central Park showcase.
 *
 * Everything is relative to when it runs, so a reseed always looks current. Payments run in test mode
 * while seeding (no Stripe calls), and emails land in the /dev inbox.
 */
import { get, all, run, now } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail, type SessionUser } from '../src/lib/server/auth.ts';
import { rotateInvite, acceptInvite, addClubRole } from '../src/lib/server/teams.ts';
import { createHouseholdInvite, addPlayer, createPlayerLogin, confirmConsent } from '../src/lib/server/households.ts';
import { addOrgRole, createOrg } from '../src/lib/server/orgs.ts';
import { signUpFreeAgent } from '../src/lib/server/roles.ts';
import { createEvent, cancelEvent } from '../src/lib/server/events.ts';
import { setScore, addStat } from '../src/lib/server/scores.ts';
import { createTeamCharge, markLine, startCheckout, markLineRefunded } from '../src/lib/server/payments.ts';
import { createForm, submitForm } from '../src/lib/server/forms.ts';
import { createVenue } from '../src/lib/server/venues.ts';
import { createTicketEvent, setPricing, updateTicketEvent, placeOrder, buyerOrder } from '../src/lib/server/tickets.ts';
import { scanTicket } from '../src/lib/server/checkin.ts';
import { outbox } from '../src/lib/server/email.ts';
import type { Signup } from './ops.ts';

type At = (dayOffset: number, hour: number, minute?: number) => string;

export async function seedShowcase(opts: { password: string; origin: string; signupDemo: Signup; at: At }) {
	const { password, origin, signupDemo, at } = opts;
	const user = async (email: string) => (await loadUser((await findUserByEmail(email))!.id))!;
	const demo = (local: string) => `${local}@demo.somossports.com`;
	const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
	const playerId = async (first: string, last: string) => (await get<{ id: string }>('SELECT id FROM players WHERE first_name = ? AND last_name = ?', first, last))!.id;
	const accounts: [string, string][] = [];
	const person = async (local: string, name: string, household: string | null, what: string, extra: Record<string, unknown> = {}) => {
		const u = await signupDemo({ name, email: demo(local), password, ...(household ? { householdName: household } : {}), ...extra } as never);
		accounts.push([local, what]);
		return u;
	};

	const ana = await user(demo('ana'));
	const dana = await user(demo('coach.dana'));
	const sam = await user(demo('coach.sam'));
	const wei = await user(demo('wei'));
	const ngozi = await user(demo('ngozi'));
	const director = await user(demo('director'));
	const recAdmin = await user(demo('rec.admin'));
	const thunder = await teamId('Bayside Thunder U12G');
	const hawks = await teamId('Harbor Hawks U14B');
	const mia = await playerId('Mia', 'Rivera');
	const ava = await playerId('Ava', 'Chen');
	const jayden = await playerId('Jayden', 'Okafor');
	const leo = await playerId('Leo', 'Rivera');
	const club = (await get<{ id: string }>("SELECT id FROM clubs WHERE name = 'Bayside Youth Sports'"))!.id;
	const parks = (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;

	// ---------- Staff of every kind ----------
	const tess = await person('manager.tess', 'Tess Romero', 'Romero family', 'Team manager (not coach): Thunder U12G');
	const code = (await rotateInvite(dana, thunder, 'staff', 'manager')).staffInviteCode!;
	await acceptInvite(tess, code);
	await rotateInvite(dana, thunder, 'staff', 'coach');
	for (const [local, name, role, what] of [
		['registrar', 'Renee Walsh', 'registrar', 'Club registrar: Bayside Youth Sports'],
		['treasurer', 'Omar Haddad', 'treasurer', 'Club treasurer: Bayside Youth Sports'],
		['club.scheduler', 'Kendra Ito', 'scheduler', 'Club scheduler: Bayside Youth Sports']
	] as const) {
		await person(local, name, `${name.split(' ')[1]} family`, what);
		await addClubRole(director, club, demo(local), role);
	}
	for (const [local, name, role, what] of [
		['league.scheduler', 'Hector Ruiz', 'scheduler', 'League scheduler: San Mateo Parks & Rec'],
		['refcoord', 'Dee Washington', 'ref_coordinator', 'Ref coordinator: San Mateo Parks & Rec'],
		['tickets', 'Paula Brandt', 'ticketing', 'Ticketing staff: Parks & Rec and Aragon High'],
		['gate', 'Andre Mills', 'scanner', 'Gate scanner: checks tickets in (Parks & Rec and Aragon High)']
	] as const) {
		await person(local, name, null, what);
		await addOrgRole(recAdmin, parks, demo(local), role);
	}

	// ---------- Families of every shape ----------
	// An 8-year-old with her own login, after Wei approved it from the consent email.
	const nina = await addPlayer(wei, { firstName: 'Nina', lastName: 'Chen', birthdate: yearsAgo(8), color: '#7c3aed' });
	await createPlayerLogin(wei, nina.id, { email: demo('nina'), password, parentalConsent: true }, origin);
	const consent = [...outbox].reverse().find((m) => m.to === wei.email && /consent\/([\w-]+)/.test(m.text));
	const token = consent?.text.match(/consent\/([\w-]+)/)?.[1];
	if (token) {
		await confirmConsent(token, origin);
		await run('UPDATE users SET email_verified_at = ? WHERE email = ?', now(), demo('nina'));
		accounts.push(['nina', 'Kid login (8): Wei approved it; restricted (no chat, no RSVPs)']);
	}
	// Grandma helps the Okafors with pickups.
	const inv = await createHouseholdInvite(ngozi);
	await person('grandma.rose', 'Rose Okafor', null, 'Grandparent: second guardian in the Okafor family', { inviteCode: inv.code });
	// A family looking for a team: their son signed up as a free agent.
	const jamal = await person('jamal', 'Jamal Wright', 'Wright family', 'Parent of a free agent (Kofi, 10) waiting to be placed');
	const div = await get<{ id: string; born_after: string | null; born_before: string | null }>(
		`SELECT d.id, d.born_after, d.born_before FROM divisions d JOIN leagues l ON l.id = d.league_id
		 WHERE l.registration_open = 1 AND l.sport = 'soccer' ORDER BY d.created_at LIMIT 1`
	);
	const kofiBorn = div?.born_after && div.born_before ? midpoint(div.born_after, div.born_before) : yearsAgo(10);
	const kofi = await addPlayer(jamal, { firstName: 'Kofi', lastName: 'Wright', birthdate: kofiBorn });
	if (div) await signUpFreeAgent(await loadUser(jamal.id).then((u) => u!), div.id, { playerId: kofi.id, positions: 'Defense', note: 'New to the area, played two seasons of rec.' }).catch((e) => console.warn('[showcase] free agent skipped:', String(e)));
	// A fan with no team: just buys tickets.
	const fan = await person('fan.alex', 'Alex Moreno', null, 'Fan: buys tickets, no team');
	// Brand new: sees the welcome questions on first sign-in.
	const newbie = await person('newbie', 'Sam Newman', 'Newman family', 'Brand-new sign-up: sees the welcome questions');

	// ---------- Schedule: a rained-out practice and past games with scores ----------
	const extra = await createEvent(dana, thunder, { type: 'practice', title: 'Extra touches session', startsAt: at(2, 18), endsAt: at(2, 19), locationName: 'Bayside Park Field 3', address: '1200 Shoreline Dr, San Mateo, CA' });
	await cancelEvent(dana, extra.id, 'Field closed after the rain. Rest up for Saturday!', true);
	const results: [number, string, number, number, number][] = [
		[-21, 'Comets', 3, 1, 2],
		[-14, 'Galaxy', 1, 1, 1],
		[-7, 'Mustangs', 0, 2, 0]
	];
	for (const [day, opponent, us, them, miaGoals] of results) {
		const ev = await createEvent(dana, thunder, { type: 'game', opponent, homeAway: day === -14 ? 'away' : 'home', startsAt: at(day, 9), endsAt: at(day, 10, 30), locationName: 'Bayside Park Field 3', address: '1200 Shoreline Dr, San Mateo, CA' });
		for (let g = 0; g < miaGoals; g++) await addStat(dana, ev.id, { stat: 'goal', playerId: mia });
		for (let g = 0; g < us - miaGoals; g++) await addStat(dana, ev.id, { stat: 'goal', playerId: ava });
		for (let g = 0; g < them; g++) await addStat(dana, ev.id, { stat: 'goal', side: 'them' });
		await setScore(dana, ev.id, { status: 'final' });
	}
	for (const [day, opponent, us, them] of [[-10, 'Wolves', 48, 41], [-3, 'Titans', 37, 44]] as const) {
		const ev = await createEvent(sam, hawks, { type: 'game', opponent, homeAway: 'home', startsAt: at(day, 13), endsAt: at(day, 14, 30), locationName: 'Harbor Middle School Gym', address: '400 Harbor Blvd, Belmont, CA' });
		await setScore(sam, ev.id, { us, them, status: 'final' });
	}

	// ---------- Money in every state ----------
	const linesOf = async (chargeId: string) =>
		all<{ id: string; household_id: string | null; player_id: string | null }>('SELECT id, household_id, player_id FROM payments WHERE charge_id = ? ORDER BY id', chargeId);
	const dues = await createTeamCharge(dana, thunder, { kind: 'dues', title: 'Winter session dues', amountCents: 15000, dueAt: at(10, 23, 59), note: 'Covers field time, referees and end-of-season party.' });
	for (const l of await linesOf(dues.id)) {
		if (l.player_id === ava) await markLine(dana, l.id, 'paid'); // cash at practice
		else if (l.player_id === mia) continue; // still due: shows in Ana's Needs you
		else if ((l.id.charCodeAt(l.id.length - 1) & 1) === 0) {
			const payer = await get<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL LIMIT 1', l.household_id);
			if (payer) await startCheckout((await loadUser(payer.id))!, l.id, origin); // paid by card (test mode)
		}
	}
	const fee = await createTeamCharge(sam, hawks, { kind: 'dues', title: 'Holiday tournament fee', amountCents: 4000, dueAt: at(-5, 23, 59) });
	for (const l of await linesOf(fee.id)) if (l.player_id === jayden) await startCheckout(ngozi, l.id, origin); // Leo's stays overdue
	const pizza = await createTeamCharge(sam, hawks, { kind: 'dues', title: 'Pizza night', amountCents: 1200, dueAt: at(-12, 23, 59) });
	for (const l of await linesOf(pizza.id))
		if (l.player_id === jayden) {
			await startCheckout(ngozi, l.id, origin);
			await markLineRefunded(l.id); // the night was called off
		} else if (l.player_id === leo) await markLine(sam, l.id, 'waived');

	// ---------- Forms ----------
	const waiver = await createForm(dana, { teamId: thunder }, { kind: 'waiver' });
	await submitForm(ana, waiver.id, { playerId: mia, signedName: 'Ana Rivera', answers: {} }); // Wei hasn't signed for Ava yet
	const medical = await createForm(sam, { teamId: hawks }, { kind: 'medical' });
	await submitForm(ngozi, medical.id, { playerId: jayden, signedName: 'Ngozi Okafor', answers: { emergency: 'Rose Okafor (grandmother)', allergies: 'None' } }).catch(() => {});

	// ---------- Tickets: Aragon High homecoming tonight, fans already at the gate ----------
	const ad = await person('ad.martinez', 'Luis Martinez', 'Martinez family', 'Athletic director: Aragon High (ticketed home games)');
	const aragon = await createOrg(ad, { name: 'Aragon High School Athletics', kind: 'school', city: 'San Mateo', about: 'Dons football, basketball and volleyball home games.' });
	for (const local of ['tickets', 'gate']) await addOrgRole(ad, aragon.id, demo(local), local === 'gate' ? 'scanner' : 'ticketing');
	const stadium = await createVenue(ad, aragon.id, { name: 'Aragon Stadium', address: '900 Alameda de las Pulgas, San Mateo, CA 94402' });
	const kickoff = new Date(Date.now() + 3 * 3600_000);
	kickoff.setUTCMinutes(0, 0, 0);
	const homecoming = await createTicketEvent(ad, aragon.id, { venueId: stadium.id, title: 'Homecoming: Aragon vs Hillsdale', startsAt: kickoff.toISOString(), description: 'Halftime court, band and the alumni tailgate. Gates open an hour before kickoff.' });
	await setPricing(ad, homecoming.id, {
		tiers: [
			{ key: 'adult', name: 'Adult', kind: 'admission', priceCents: 1000, color: '#1d4ed8' },
			{ key: 'student', name: 'Student (with ID)', kind: 'admission', priceCents: 500, color: '#16a34a' },
			{ key: 'kid', name: 'Child (12 and under)', kind: 'admission', priceCents: 300, color: '#d97706' },
			{ key: 'lot', name: 'Student lot', kind: 'parking', priceCents: 800, color: '#6b7280', capacity: 150 }
		],
		sections: {}
	});
	await updateTicketEvent(ad, homecoming.id, { admissionCapacity: 2000, status: 'on_sale' });
	const hcCode = (await get<{ code: string }>('SELECT code FROM ticket_events WHERE id = ?', homecoming.id))!.code;
	const tier = async (eventId: string, name: string) => (await get<{ id: string }>('SELECT id FROM ticket_tiers WHERE ticket_event_id = ? AND name = ?', eventId, name))!.id;
	const [adult, student, kid, lot] = [await tier(homecoming.id, 'Adult'), await tier(homecoming.id, 'Student (with ID)'), await tier(homecoming.id, 'Child (12 and under)'), await tier(homecoming.id, 'Student lot')];
	const buyers: [SessionUser | null, string, string, { tierId: string; qty: number }[]][] = [
		[fan, 'Alex Moreno', fan.email, [{ tierId: adult, qty: 2 }, { tierId: lot, qty: 1 }]],
		[null, 'Maria Lopez', 'maria.lopez@example.com', [{ tierId: adult, qty: 2 }, { tierId: kid, qty: 2 }]],
		[null, 'Devon Price', 'devon.price@example.com', [{ tierId: student, qty: 3 }]],
		[null, 'Hannah Cole', 'hannah.cole@example.com', [{ tierId: adult, qty: 1 }]],
		[null, 'Tom Becker', 'tom.becker@example.com', [{ tierId: adult, qty: 4 }, { tierId: lot, qty: 1 }]],
		[null, 'Aiyana Gray', 'aiyana.gray@example.com', [{ tierId: student, qty: 2 }, { tierId: kid, qty: 1 }]]
	];
	const gate = await user(demo('gate'));
	let scanned = 0;
	for (const [i, [u, name, email, types]] of buyers.entries()) {
		const placed = await placeOrder(u, hcCode, { types, name, email }, origin);
		const order = await buyerOrder(null, placed.orderId, placed.token);
		// The first few groups are already through the gate.
		if (i < 3) for (const item of order.items) if (item.qr && item.kind !== 'parking') {
			await scanTicket(gate, homecoming.id, { code: item.qr, gate: i % 2 ? 'Visitor gate' : 'Main gate' });
			scanned++;
		}
	}
	// Seats for the Central Park showcase (ten days out).
	const showcase = await get<{ id: string; code: string }>("SELECT id, code FROM ticket_events WHERE title LIKE 'Spring Showcase%'");
	if (showcase) {
		const seats = (await all<{ id: string }>(
			`SELECT x.id FROM venue_seats x JOIN venue_sections s ON s.id = x.section_id JOIN ticket_events e ON e.venue_id = s.venue_id
			 WHERE e.id = ? AND s.name = '102' AND x.row_label = 'C' ORDER BY x.seat_label LIMIT 4`,
			showcase.id
		)).map((r) => r.id);
		if (seats.length) await placeOrder(fan, showcase.code, { seats, name: 'Alex Moreno', email: fan.email }, origin);
	}

	// A few people picked their own app icon.
	for (const [email, icon] of [[ana.email, 'soccer'], [sam.email, 'basketball'], [ngozi.email, 'night'], [wei.email, 'tennis']] as const)
		await run('UPDATE users SET app_icon = ? WHERE email = ?', icon, email);

	// The brand-new account hasn't answered the welcome questions.
	await run('UPDATE users SET onboarded_at = NULL WHERE id = ?', newbie.id);
	return { accounts, homecoming: { title: 'Homecoming: Aragon vs Hillsdale', orders: buyers.length, scanned } };
}

function yearsAgo(y: number) {
	const d = new Date();
	return `${d.getUTCFullYear() - y}-04-15`;
}

function midpoint(a: string, b: string) {
	return new Date((Date.parse(a) + Date.parse(b)) / 2).toISOString().slice(0, 10);
}
