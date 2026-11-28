import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, run, closeDb, now } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createTeam } from '../src/lib/server/teams.ts';
import { addOrgRole, createLeague, createDivision, createOrg, decideRegistration, registerTeam, removeOrgRole, scheduleDivision, withdrawTeam } from '../src/lib/server/orgs.ts';
import { divisionFreeAgents, orgToday, placeFreeAgent } from '../src/lib/server/roles.ts';
import { placeRef } from '../src/lib/server/refs.ts';
import { setDivisionFee } from '../src/lib/server/payments.ts';
import { createForm, deleteForm, submitForm, teamForms } from '../src/lib/server/forms.ts';
import { createVenue, deleteVenue } from '../src/lib/server/venues.ts';
import { createTicketEvent } from '../src/lib/server/tickets.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(who.includes('@') ? who : `${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const orgId = async () => (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

/** A fresh round-robin division in the seeded org, with `n` of Lisa's new teams accepted. */
async function division(name: string, n: number, opts: { fee?: number } = {}) {
	const admin = await as('rec.admin');
	const org = await orgId();
	const league = await createLeague(admin, org, { name, sport: 'soccer', season: 'Fall 2027' });
	const div = (await createDivision(admin, league.id, { name: 'Open', gender: 'coed', format: 'round_robin' })).divisions[0];
	if (opts.fee) await setDivisionFee(admin, div.id, opts.fee);
	const lisa = await as('coach.lisa');
	const teams: string[] = [];
	for (let i = 0; i < n; i++) {
		const t = await createTeam(lisa, { name: `${name} ${i + 1}`, sport: 'soccer', season: 'Fall 2027' });
		await registerTeam(lisa, div.id, t.id);
		await decideRegistration(admin, div.id, t.id, 'accept');
		teams.push(t.id);
	}
	return { admin, org, lisa, div, teams };
}

test('signed waivers survive deleting the form or the player', async () => {
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const mia = (await get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Mia' AND last_name = 'Rivera'"))!.id;
	const form = await createForm(dana, { teamId: thunder }, { kind: 'waiver', title: 'Keep me waiver' });
	await submitForm(ana, form.id, { playerId: mia, signedName: 'Ana Rivera', answers: {} });
	await deleteForm(dana, form.id);
	assert.ok(await get('SELECT 1 FROM forms WHERE id = ? AND archived_at IS NOT NULL', form.id), 'a signed form is archived, not deleted');
	assert.ok(!(await teamForms(dana, thunder)).some((f) => f.id === form.id), 'and leaves the team’s list');
	const r = await get<{ player_name: string }>('SELECT player_name FROM form_responses WHERE form_id = ? AND player_id = ?', form.id, mia);
	assert.equal(r!.player_name, 'Mia Rivera', 'the signature keeps who it was for');
	await assert.rejects(submitForm(ana, form.id, { playerId: mia, signedName: 'Ana Rivera', answers: {} }), /removed by the team/);
	// An unsigned form really goes.
	const blank = await createForm(dana, { teamId: thunder }, { kind: 'custom', title: 'Nobody answered' });
	await deleteForm(dana, blank.id);
	assert.ok(!(await get('SELECT 1 FROM forms WHERE id = ?', blank.id)));
});

test('registration: leaving drops an unpaid fee; acceptance respects the cap and the schedule', async () => {
	const { admin, lisa, div, teams } = await division('Fee League', 2, { fee: 30000 });
	const due = () => get<{ n: number }>("SELECT COUNT(*)::int n FROM payments p JOIN charges c ON c.id = p.charge_id WHERE c.division_id = ? AND p.payer_team_id = ? AND p.status = 'due'", div.id, teams[0]);
	assert.equal((await due())!.n, 1);
	await withdrawTeam(lisa, div.id, teams[0]);
	assert.equal((await due())!.n, 0, 'a team that withdrew owes nothing');
	// Capped at 2: a third accepted team is refused even when several were pending.
	await run('UPDATE divisions SET max_teams = 2 WHERE id = ?', div.id);
	const extra = [];
	for (const name of ['Late A', 'Late B']) {
		const t = await createTeam(lisa, { name, sport: 'soccer', season: 'Fall 2027' });
		await registerTeam(lisa, div.id, t.id);
		extra.push(t.id);
	}
	await decideRegistration(admin, div.id, extra[0], 'accept');
	await assert.rejects(decideRegistration(admin, div.id, extra[1], 'accept'), /full/);
	await run('UPDATE divisions SET max_teams = NULL WHERE id = ?', div.id);
	await scheduleDivision(admin, div.id, { firstGameAt: '2027-09-04T16:00:00Z', gameMinutes: 60 });
	await assert.rejects(decideRegistration(admin, div.id, extra[1], 'accept'), /already been scheduled/);
});

test('weekly rounds keep their local time across the end of daylight saving', async () => {
	const { admin, div } = await division('DST League', 4);
	// Sat Oct 30 2027, 9:00 PDT. DST ends Sun Nov 7, so round 3 (Nov 13) is in PST.
	await scheduleDivision(admin, div.id, { firstGameAt: '2027-10-30T16:00:00Z', gameMinutes: 60, daysBetweenRounds: 7, timeZone: 'America/Los_Angeles' });
	const starts = async (round: number) => (await get<{ starts_at: string }>('SELECT starts_at FROM matches WHERE division_id = ? AND round = ? AND slot = 0', div.id, round))!.starts_at;
	assert.equal(await starts(1), '2027-10-30T16:00:00.000Z');
	assert.equal(await starts(2), '2027-11-06T16:00:00.000Z');
	assert.equal(await starts(3), '2027-11-13T17:00:00.000Z', 'still 9:00 on the clock');
});

test('free agents: placing needs a waiting sign-up; gate staff see no kids and place no refs', async () => {
	const { admin, org, div, teams } = await division('FA League', 2);
	const leo = (await get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Leo'"))!.id;
	const ana = await as('ana');
	await run("INSERT INTO free_agents (id, division_id, player_id, user_id, status, created_at) VALUES ('fa_gone', ?, ?, ?, 'withdrawn', ?)", div.id, leo, ana.id, now());
	await assert.rejects(placeFreeAgent(admin, 'fa_gone', teams[0]), /withdrew/);
	await run("UPDATE free_agents SET status = 'waiting' WHERE id = 'fa_gone'");
	const wei = await as('wei');
	await addOrgRole(admin, org, wei.email, 'scanner');
	await assert.rejects(divisionFreeAgents(wei, div.id), ApiError, 'scanners don’t see the free-agent list');
	const day = await orgToday(wei, org, {});
	assert.deepEqual([day.freeAgents.length, day.registrations.length, day.unpaid.cents], [0, 0, 0]);
	assert.ok((await orgToday(admin, org, {})).freeAgents.some((f) => f.id === 'fa_gone'), 'admins still do');
	const s = await scheduleDivision(admin, div.id, { firstGameAt: '2027-09-11T16:00:00Z', gameMinutes: 60 });
	await assert.rejects(placeRef(wei, { matchId: s.matches[0].id, refUserId: admin.id, mode: 'request' }), ApiError, 'scanners don’t place refs');
});

test('org staff can be removed, but never the last admin', async () => {
	const dana = await as('coach.dana');
	const o = await createOrg(dana, { name: 'Solo Org', kind: 'league' });
	await assert.rejects(removeOrgRole(dana, o.id, dana.id, 'admin'), /at least one/);
	const wei = await as('wei');
	await addOrgRole(dana, o.id, wei.email, 'scheduler');
	const after = await removeOrgRole(dana, o.id, wei.id, 'scheduler');
	assert.ok(!after.staff.some((s) => s.userId === wei.id));
});

test('a venue with ticketed events says so instead of failing', async () => {
	const admin = await as('rec.admin');
	const org = await orgId();
	const v = await createVenue(admin, org, { name: 'Keep Me Field' });
	await createTicketEvent(admin, org, { venueId: v.id, title: 'Opener', startsAt: new Date(Date.now() + 9 * 86400_000).toISOString() });
	await assert.rejects(deleteVenue(admin, v.id), /ticketed events/);
});
