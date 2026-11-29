import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { signup } from '../src/lib/server/accounts.ts';
import { createTeam } from '../src/lib/server/teams.ts';
import { createEvent } from '../src/lib/server/events.ts';
import { createLeague, createDivision, registerTeam, decideRegistration, scheduleDivision, division, recordScore } from '../src/lib/server/orgs.ts';
import { myRoles, saveRoles, addSelfAsPlayer, needsAnswer, orgToday, orgSchedule, setSubAvailability, availableSubs, signUpFreeAgent, placeFreeAgent } from '../src/lib/server/roles.ts';
import { createTeamCharge, myPayments, startCheckout, markLine, setDivisionFee, sendPaymentReminders } from '../src/lib/server/payments.ts';
import { addStat, setScore, gameSheet, deleteStat, setScorekeeper, teamStats, standings } from '../src/lib/server/scores.ts';
import { createForm, formTodos, submitForm, formStatus, setEligibility, remindForm } from '../src/lib/server/forms.ts';
import { listChannels, sendMessage, createDirect, deleteMessage, reportMessage, listReports, resolveReport } from '../src/lib/server/chat.ts';
import { setPublic, publicOrg } from '../src/lib/server/publicpages.ts';
import { driveTime } from '../src/lib/server/travel.ts';
import { today } from '../src/lib/server/today.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(who.includes('@') ? who : `${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const orgId = async () => (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;
const soon = (days: number, hour = 10) => {
	const d = new Date(Date.now() + days * 86400_000);
	d.setUTCHours(hour, 0, 0, 0);
	return d.toISOString();
};

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('roles: pick on joining, an adult adds themselves as a player, and the checklist follows', async () => {
	const u = await signup({ name: 'Jordan Ellis', email: 'jordan.test@example.com', password: 'a-long-password-1', acceptTerms: true }, 'http://localhost');
	let r = await myRoles(u);
	assert.equal(r.onboarded, false);
	await assert.rejects(saveRoles(u, []), ApiError);
	r = await saveRoles(u, ['player', 'ref']);
	assert.deepEqual(r.picked, ['player', 'ref']);
	assert.ok(r.onboarded);
	assert.ok(r.setup.some((s) => s.id === 'add_self' && !s.done));
	await assert.rejects(addSelfAsPlayer(u, { birthdate: '2015-01-01' }), ApiError, 'kids are added by a parent');
	r = await addSelfAsPlayer(await loadUser(u.id).then((x) => x!), { birthdate: '1990-05-04' });
	assert.ok(r.selfPlayerId);
	assert.ok(r.setup.find((s) => s.id === 'add_self')!.done);
	// Coaching a team makes you a coach whether or not you picked it.
	const dana = await as('coach.dana');
	assert.ok((await myRoles(dana)).roles.includes('coach'));
	assert.ok((await myRoles(await as('rec.admin'))).roles.includes('organizer'));
});

test('Today lists what is waiting: unanswered RSVPs per kid, with the kid filter', async () => {
	const ana = await as('ana');
	const { needs, kids } = await needsAnswer(ana);
	assert.ok(kids.length >= 3);
	const rsvps = needs.filter((n) => n.kind === 'rsvp');
	assert.ok(rsvps.length > 0, 'the week has games without an answer');
	assert.ok(rsvps.every((n) => kids.some((k) => k.id === n.playerId)));
	const t = await today(ana, {});
	assert.ok(Array.isArray(t.needs) && t.kids.length === kids.length);
});

test('organizer mode: the day, games without refs, and the field schedule are for staff only', async () => {
	const admin = await as('rec.admin');
	const org = await orgId();
	const sched = await orgSchedule(admin, org, { from: new Date().toISOString(), to: new Date(Date.now() + 21 * 86400_000).toISOString() });
	assert.ok(sched.games.length > 0);
	assert.ok(sched.locations.includes('San Mateo Recreation Center Gym'));
	const day = await orgToday(admin, org, {});
	assert.ok(day.channelId, 'an organization has a coaches channel');
	assert.ok(day.registrations.length >= 1, 'teams waiting to be accepted');
	await assert.rejects(orgToday(await as('ana'), org, {}), ApiError);
	// Coaches with a team in the league are in the coaches' channel; families are not.
	assert.ok((await listChannels(await as('coach.sam'))).some((c) => c.kind === 'org'));
	assert.ok(!(await listChannels(await as('ana'))).some((c) => c.kind === 'org'));
});

test('free agents: sign up for a division, the organizer places them on a team', async () => {
	const admin = await as('rec.admin');
	const org = await orgId();
	const league = await createLeague(admin, org, { name: 'Adult Coed Volleyball', sport: 'volleyball', season: 'Spring 2027' });
	const div = (await createDivision(admin, league.id, { name: 'Open', gender: 'open', format: 'round_robin' })).divisions[0];
	const jordan = await as('jordan.test@example.com');
	const signed = await signUpFreeAgent(jordan, div.id, { positions: 'Setter' });
	assert.equal(signed[0].status, 'waiting');
	const coach = await as('coach.lisa');
	const team = await createTeam(coach, { name: 'Net Results', sport: 'volleyball', season: 'Spring 2027' });
	await registerTeam(coach, div.id, team.id);
	await decideRegistration(admin, div.id, team.id, 'accept');
	await assert.rejects(placeFreeAgent(coach, signed[0].id, team.id), ApiError, 'only the organizer places players');
	const placed = await placeFreeAgent(admin, signed[0].id, team.id);
	assert.equal(placed.find((f) => f.id === signed[0].id)!.status, 'placed');
	assert.ok(await get('SELECT 1 FROM roster WHERE team_id = ? AND player_id = ?', team.id, signed[0].playerId));
	// Subbing: available players show up for coaches in that sport.
	await setSubAvailability(jordan, { available: true, sports: ['volleyball'], positions: 'Setter', city: 'San Mateo' });
	const other = await createTeam(coach, { name: 'Dig Deep', sport: 'volleyball', season: 'Spring 2027' });
	assert.ok((await availableSubs(coach, other.id)).some((s) => s.userId === jordan.id));
	assert.ok(!(await availableSubs(coach, team.id)).some((s) => s.userId === jordan.id), 'not someone already on the team');
});

test('payments: dues per player, split costs, test checkout, cash and reminders', async () => {
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const players = Number((await get<{ n: number }>('SELECT COUNT(*)::int n FROM roster WHERE team_id = ?', thunder))!.n);
	const dues = await createTeamCharge(dana, thunder, { kind: 'dues', title: 'Spring dues', amountCents: 8500, dueAt: soon(2) });
	assert.equal(dues.lines.length, players);
	assert.equal(dues.totals.dueCents, players * 8500);
	const split = await createTeamCharge(dana, thunder, { kind: 'expense', title: 'Tournament hotel block', amountCents: 100001 });
	assert.equal(split.lines.reduce((n, l) => n + l.amountCents, 0), 100001, 'shares add up to the total exactly');
	await assert.rejects(createTeamCharge(await as('ana'), thunder, { title: 'x', amountCents: 500 }), ApiError);
	const ana = await as('ana');
	const mine = await myPayments(ana);
	assert.equal(mine.provider, 'test');
	const line = mine.due.find((l) => l.chargeId === dues.id)!;
	assert.ok(line.canPay);
	const res = await startCheckout(ana, line.id, 'http://localhost');
	assert.match(res.url, /payments\?paid=/);
	assert.ok((await myPayments(ana)).paid.some((l) => l.id === line.id));
	await assert.rejects(startCheckout(ana, line.id, 'http://localhost'), ApiError, 'can’t pay twice');
	const someone = dues.lines.find((l) => l.householdId !== ana.householdId)!;
	await assert.rejects(startCheckout(ana, someone.id, 'http://localhost'), ApiError, 'can’t pay another family’s line');
	const after = await markLine(dana, someone.id, 'paid');
	assert.equal(after.lines.find((l) => l.id === someone.id)!.method, 'cash');
	await sendPaymentReminders();
	assert.ok(await get("SELECT 1 FROM notifications WHERE kind = 'payment' AND title LIKE 'Due soon%'"));
});

test('league fees: charged when a team is accepted; eligibility blocks a team with over-age players', async () => {
	const admin = await as('rec.admin');
	const org = await orgId();
	const league = await createLeague(admin, org, { name: 'Summer Soccer', sport: 'soccer', season: 'Summer 2027' });
	const div = (await createDivision(admin, league.id, { name: 'U10 Coed', ageGroup: 'U10', gender: 'coed', format: 'round_robin' })).divisions[0];
	await setDivisionFee(admin, div.id, 25000);
	const year = new Date().getUTCFullYear();
	await setEligibility(admin, div.id, { bornAfter: `${year - 10}-01-01` });
	const dana = await as('coach.dana');
	await assert.rejects(registerTeam(dana, div.id, await teamId('Bayside Thunder U12G')), /outside this division’s age range/);
	const mike = await as('coach.mike');
	const strikers = await teamId('San Mateo Strikers U10B');
	const ok = (await get<{ n: number }>(`SELECT COUNT(*)::int n FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? AND p.birthdate < ?`, strikers, `${year - 10}-01-01`))!.n;
	if (Number(ok) === 0) {
		await registerTeam(mike, div.id, strikers);
		await decideRegistration(admin, div.id, strikers, 'accept');
		const d = await division(admin, div.id);
		assert.equal(d.feeCents, 25000);
		assert.equal(d.teams.find((t) => t.teamId === strikers)!.fee, 'due');
		assert.ok((await myPayments(mike)).due.some((l) => l.kind === 'registration' && l.canPay));
	}
});

test('live score: stats add to the score, final records the league result and builds a recap', async () => {
	const admin = await as('rec.admin');
	const org = await orgId();
	const league = await createLeague(admin, org, { name: 'Fall Futsal', sport: 'soccer', season: 'Fall 2027' });
	const div = (await createDivision(admin, league.id, { name: 'U12 Girls', gender: 'girls', format: 'round_robin' })).divisions[0];
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const lisa = await as('coach.lisa');
	const rivals = await createTeam(lisa, { name: 'Score Test Sharks', sport: 'soccer', season: 'Fall 2027' });
	await registerTeam(dana, div.id, thunder);
	await registerTeam(lisa, div.id, rivals.id);
	for (const t of [thunder, rivals.id]) await decideRegistration(admin, div.id, t, 'accept');
	const s = await scheduleDivision(admin, div.id, { firstGameAt: soon(1, 17), gameMinutes: 60, locationName: 'Field 1' });
	const match = s.matches[0];
	const ev = (await get<{ id: string }>('SELECT id FROM events WHERE match_id = ? AND team_id = ?', match.id, thunder))!.id;
	const mia = (await get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Mia' AND last_name = 'Rivera'"))!.id;
	const goalsBefore = (await teamStats(dana, thunder)).players.find((p) => p.playerId === mia)!.totals.goal ?? 0;
	const winsBefore = (await teamStats(dana, thunder)).record.w;
	const ana = await as('ana');
	await assert.rejects(addStat(ana, ev, { stat: 'goal', playerId: mia }), ApiError, 'parents can’t keep score until handed the book');
	await setScorekeeper(dana, ev, ana.id);
	let sheet = await addStat(ana, ev, { stat: 'goal', playerId: mia });
	sheet = await addStat(ana, ev, { stat: 'goal', playerId: mia });
	sheet = await addStat(ana, ev, { stat: 'assist', playerId: mia });
	sheet = await addStat(ana, ev, { stat: 'goal', side: 'them' });
	assert.deepEqual([sheet.score!.us, sheet.score!.them], [2, 1]);
	const oops = sheet.stats.find((x) => x.side === 'them')!;
	sheet = await deleteStat(ana, oops.id);
	assert.equal(sheet.score!.them, 0, 'removing a goal takes it off the score');
	sheet = await setScore(dana, ev, { status: 'final' });
	assert.match(sheet.recap!, /Goals: Mia \(2\)/);
	const status = async () => (await get<{ status: string }>('SELECT status FROM matches WHERE id = ?', match.id))!.status;
	assert.equal(await status(), 'scheduled', 'one team’s final is only a report');
	const asked = await get<{ title: string }>("SELECT title FROM notifications WHERE user_id = ? AND kind = 'league' ORDER BY created_at DESC LIMIT 1", admin.id);
	assert.match(asked!.title, /score to confirm/, 'the league is asked to confirm');
	const other = (await get<{ id: string }>('SELECT id FROM events WHERE match_id = ? AND team_id = ?', match.id, rivals.id))!.id;
	assert.equal((await gameSheet(lisa, other)).score?.status ?? null, null, 'the other team’s scorebook is left alone');
	await setScore(lisa, other, { us: 5, them: 0, status: 'final' });
	assert.equal(await status(), 'scheduled', 'scores that disagree wait for the league');
	assert.deepEqual([(await gameSheet(dana, ev)).score!.us, (await gameSheet(dana, ev)).score!.them], [2, 0], 'and never overwrite the first team’s');
	await setScore(lisa, other, { us: 0, them: 2, status: 'final' });
	assert.equal(await status(), 'final', 'both teams agreeing makes it official');
	const theirs = await gameSheet(lisa, other);
	assert.deepEqual([theirs.score!.us, theirs.score!.them], [0, 2], 'the other team sees it from their side'); 
	const table = await standings(div.id);
	assert.equal(table[0].teamId, thunder);
	assert.equal(table[0].pts, 3);
	const stats = await teamStats(dana, thunder);
	assert.equal(stats.players.find((p) => p.playerId === mia)!.totals.goal, goalsBefore + 2);
	assert.equal(stats.record.w, winsBefore + 1);
	// The league corrects it: both teams' records follow.
	const thunderHome = match.home.teamId === thunder;
	await recordScore(admin, match.id, thunderHome ? { homeScore: 3, awayScore: 1 } : { homeScore: 1, awayScore: 3 });
	assert.deepEqual([(await gameSheet(dana, ev)).score!.us, (await gameSheet(dana, ev)).score!.them], [3, 1]);
	assert.deepEqual([(await gameSheet(lisa, other)).score!.us, (await gameSheet(lisa, other)).score!.them], [1, 3]);
});

test('forms: a team waiver shows up for families, gets signed, and staff see who is missing', async () => {
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const waiver = await createForm(dana, { teamId: thunder }, { kind: 'waiver' });
	const medical = await createForm(dana, { teamId: thunder }, { kind: 'medical' });
	const ana = await as('ana');
	const todos = await formTodos(ana);
	const mine = todos.find((t) => t.form.id === waiver.id)!;
	assert.ok(mine);
	await assert.rejects(submitForm(ana, waiver.id, { playerId: mine.playerId, signedName: '' }), ApiError, 'must sign');
	await submitForm(ana, waiver.id, { playerId: mine.playerId, signedName: 'Ana Rivera' });
	await assert.rejects(submitForm(ana, medical.id, { playerId: mine.playerId, signedName: 'Ana Rivera', answers: {} }), /Emergency contact/);
	await submitForm(ana, medical.id, { playerId: mine.playerId, signedName: 'Ana Rivera', answers: { contact: 'Luis Rivera 555-0100', allergies: 'Peanuts' } });
	assert.ok(!(await formTodos(ana)).some((t) => t.form.id === waiver.id && t.playerId === mine.playerId));
	const status = await formStatus(dana, medical.id);
	assert.equal(status.players.find((p) => p.playerId === mine.playerId)!.response!.answers.allergies, 'Peanuts');
	await assert.rejects(formStatus(ana, medical.id), ApiError, 'families don’t see other families’ answers');
});

test('forms: a reminder reaches families who haven’t signed and opens the form for their player', async () => {
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const form = await createForm(dana, { teamId: thunder }, { kind: 'custom', title: 'Photo release', fields: [] });
	await assert.rejects(remindForm(await as('ana'), form.id, {}, 'https://app.example'), ApiError, 'only staff remind');
	const r = await remindForm(dana, form.id, { chat: true }, 'https://app.example');
	assert.ok(r.players > 0 && r.people > 0 && r.posted);
	const ana = await as('ana');
	const n = await get<{ path: string; kind: string }>("SELECT path, kind FROM notifications WHERE user_id = ? AND kind = 'form_reminder' ORDER BY created_at DESC LIMIT 1", ana.id);
	assert.match(n!.path, new RegExp(`^/forms/${form.id}\\?player=ply_`));
	const parents = await get<{ id: string }>("SELECT id FROM channels WHERE team_id = ? AND kind = 'parents'", thunder);
	const last = await get<{ body: string }>('SELECT body FROM messages WHERE channel_id = ? ORDER BY seq DESC LIMIT 1', parents!.id);
	assert.ok(last!.body.includes(`https://app.example/forms/${form.id}`));
});

test('safer chat: guardians are included and nothing is deleted when minors are in it; reports reach the right people', async () => {
	const sam = await as('coach.sam');
	const leo = await as('leo');
	const channel = await createDirect(sam, [leo.id]);
	assert.ok(channel.members!.some((m) => m.reason === 'guardian_copy'), 'Leo’s parents are copied');
	assert.ok(channel.minors && channel.notice);
	const msg = await sendMessage(sam, channel.id, 'Great hustle today, Leo.');
	await assert.rejects(deleteMessage(sam, msg.id), /under 18/);
	await reportMessage(leo, msg.id, 'Testing the report button');
	const ana = await as('ana');
	assert.ok((await listReports(ana)).some((r) => r.messageId === msg.id), 'a guardian reviews reports in their teen’s conversations');
	assert.ok(!(await listReports(await as('coach.dana'))).some((r) => r.messageId === msg.id));
	// Adults only: you can remove your own message.
	const adults = await createDirect(sam, [ana.id]);
	const m2 = await sendMessage(sam, adults.id, 'Typo');
	await deleteMessage(sam, m2.id);
	await assert.rejects(deleteMessage(ana, m2.id), ApiError);
});

test('public league page: schedules and standings, never players or addresses', async () => {
	const admin = await as('rec.admin');
	const org = await orgId();
	await setPublic(admin, org, { public: false });
	await assert.rejects(publicOrg('san-mateo-parks-rec'), ApiError, 'not published');
	const { slug } = await setPublic(admin, org, { public: true });
	assert.equal(slug, 'san-mateo-parks-rec');
	const page = await publicOrg(slug);
	assert.ok(page.leagues.some((l) => l.divisions.some((d) => d.games.length > 0)));
	const text = JSON.stringify(page);
	assert.ok(!text.includes('Ralston Ave'), 'no street addresses');
	assert.ok(!text.includes('Mia'), 'no player names');
	await assert.rejects(setPublic(await as('coach.sam'), org, { public: true }), ApiError);
});

test('drive time: from the device or a saved home, with when to leave', async () => {
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const dana = await as('coach.dana');
	const ev = await createEvent(dana, thunder, { type: 'game', opponent: 'Drive Test', startsAt: soon(1, 18), endsAt: soon(1, 19), arriveAt: soon(1, 17), locationName: 'Central Park', address: '50 E 5th Ave, San Mateo, CA' });
	// Pretend the address was already looked up (no network in tests).
	await run('UPDATE events SET lat = 37.5650, lng = -122.3240, geocoded_at = ? WHERE id = ?', new Date().toISOString(), ev.id);
	const d = await driveTime(ana, ev.id, { lat: 37.6879, lng: -122.4702 });
	assert.ok(d);
	assert.equal(d.source, 'estimate');
	assert.ok(d.minutes > 10 && d.minutes < 60, `${d.minutes} minutes from Daly City`);
	assert.equal(Date.parse(d.arriveBy) - Date.parse(d.leaveAt), d.minutes * 60_000);
	await run('UPDATE users SET home_address = NULL, home_lat = NULL, home_lng = NULL WHERE id = ?', ana.id);
	assert.equal(await driveTime(ana, ev.id, {}), null, 'no location and no home saved');
	await run('UPDATE users SET home_lat = 37.55, home_lng = -122.30 WHERE id = ?', ana.id);
	assert.equal((await driveTime(ana, ev.id, {}))!.from, 'home');
	await assert.rejects(driveTime(await as('rec.admin'), ev.id, {}), ApiError, 'not your event');
});

test('fees: payers are charged the price plus our fee and card processing; coaches and organizers only see their price', async () => {
	const { grossUp, teamCharges } = await import('../src/lib/server/payments.ts');
	// $85 at 3%: our $2.55, card processing 2.9% + 30¢ on the total, and $85 still arrives.
	const g = grossUp(8500, 3);
	assert.deepEqual(g, { charged: 9048, platform: 255, processing: 293 });
	assert.ok(g.charged - Math.round(g.charged * 0.029 + 30) - g.platform >= 8500, 'the team receives at least its price after Stripe');

	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const c = await createTeamCharge(dana, thunder, { kind: 'dues', title: 'Fee test dues', amountCents: 8500 });
	assert.equal(c.amountCents, 8500, 'the coach sees the price they set');
	assert.ok(c.lines.every((l) => l.amountCents === 8500), 'and every family at that price');
	assert.equal(c.totals.dueCents, 8500 * c.lines.length, 'collecting the full price');
	const mine = (await myPayments(ana)).due.find((l) => l.chargeId === c.id)!;
	assert.equal(mine.amountCents, 9048, 'the family sees only the total');
	const asFamily = (await teamCharges(ana, thunder)).find((x) => x.id === c.id)!;
	assert.equal(asFamily.amountCents, 9048);
	assert.ok(asFamily.lines.every((l) => l.amountCents === 9048));
	assert.ok(await get('SELECT 1 FROM notifications WHERE user_id = ? AND body LIKE ?', ana.id, '$90.48%'), 'told the charged amount');

	// Paid in cash: it's just the price.
	const other = c.lines.find((l) => l.householdId !== ana.householdId)!;
	await markLine(dana, mine.id, 'paid');
	assert.equal((await myPayments(ana)).paid.find((l) => l.id === mine.id)!.amountCents, 8500);
	assert.ok(other);

	// A team override (set by Somos Sports, not the coach): no fee from us, card processing only.
	await run('UPDATE teams SET fee_percent = 0 WHERE id = ?', thunder);
	const c2 = await createTeamCharge(dana, thunder, { kind: 'dues', title: 'No-fee dues', amountCents: 8500 });
	assert.equal((await myPayments(ana)).due.find((l) => l.chargeId === c2.id)!.amountCents, 8785);
	await run('UPDATE teams SET fee_percent = NULL WHERE id = ?', thunder);

	// League fee: the organization sees its price, a coach sees what they'd pay.
	const admin = await as('rec.admin');
	const org = await orgId();
	await run('UPDATE organizations SET fee_percent = 2 WHERE id = ?', org);
	const league = await createLeague(admin, org, { name: 'Fee League', sport: 'soccer', season: 'Fall 2028' });
	const div = (await createDivision(admin, league.id, { name: 'Open', gender: 'open', format: 'round_robin' })).divisions[0];
	await setDivisionFee(admin, div.id, 20000);
	assert.equal((await division(admin, div.id)).feeCents, 20000);
	assert.equal((await division(dana, div.id)).feeCents, grossUp(20000, 2).charged);
	await run('UPDATE organizations SET fee_percent = NULL WHERE id = ?', org);
});

test('reports never go to the person reported; with nobody else, Somos Sports staff review them', async () => {
	const sam = await as('coach.sam');
	const ana = await as('ana');
	const hawks = (await get<{ id: string }>("SELECT id FROM teams WHERE name = 'Harbor Hawks U14B'"))!.id;
	const team = (await get<{ id: string }>("SELECT id FROM channels WHERE team_id = ? AND kind = 'team'", hawks))!;
	const prev = process.env.OPS_EMAILS;
	process.env.OPS_EMAILS = 'ngozi@demo.somossports.com';
	try {
		const msg = await sendMessage(sam, team.id, 'Something a report is about');
		await reportMessage(ana, msg.id, 'Not okay');
		assert.ok(!(await listReports(sam)).some((r) => r.messageId === msg.id), 'the coach who wrote it can’t see or close it');
		await assert.rejects(resolveReport(sam, (await listReports(await as('ngozi'))).find((r) => r.messageId === msg.id)!.id), /not found/i);
		// Someone else hears about it (the team's league admins here), never the coach who wrote it.
		const told = await all<{ user_id: string }>("SELECT user_id FROM notifications WHERE kind = 'safety' AND body LIKE '%Not okay%'");
		assert.ok(told.length > 0 && told.every((n) => n.user_id !== sam.id));

		// Adults talking privately: the report still reaches someone.
		const dm = await createDirect(sam, [ana.id]);
		const m2 = await sendMessage(sam, dm.id, 'A private message a report is about');
		await reportMessage(ana, m2.id, 'Not okay either');
		assert.ok((await listReports(await as('ngozi'))).some((r) => r.messageId === m2.id));
		assert.ok(!(await listReports(sam)).some((r) => r.messageId === m2.id));
	} finally {
		process.env.OPS_EMAILS = prev;
	}
});
