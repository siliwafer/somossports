import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb, now } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createOrg, createLeague, createDivision, registerTeam, decideRegistration } from '../src/lib/server/orgs.ts';
import { setOrgPlayerFee, orgPlayerFee, syncTeamPlayerFees, syncOrgPlayerFees, myPayments } from '../src/lib/server/payments.ts';
import { listEvents, setRsvp } from '../src/lib/server/events.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const days = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('organization registration: one payment covers a player on every team in its leagues, until it lapses', async () => {
	const admin = await as('director');
	const org = await createOrg(admin, { name: 'Fee Test League' });
	const league = await createLeague(admin, org.id, { name: 'Fall Soccer', sport: 'soccer', season: 'Fall' });
	const div = (await createDivision(admin, league.id, { name: 'Open', format: 'round_robin' })).divisions[0];
	const thunder = await teamId('Bayside Thunder U12G');
	const sparks = await teamId('Bayside Sparks U9G');

	await assert.rejects(setOrgPlayerFee(await as('ana'), org.id, { feeCents: 4000, until: days(120) }), ApiError, 'only admins set it');
	await assert.rejects(setOrgPlayerFee(admin, org.id, { feeCents: 4000, until: days(-1) }), ApiError, 'the date must be ahead');
	await setOrgPlayerFee(admin, org.id, { feeCents: 4000, until: days(120) });

	// A player on both teams.
	const mia = (await get<{ id: string }>("SELECT p.id FROM players p JOIN roster r ON r.player_id = p.id WHERE r.team_id = ? AND p.first_name = 'Mia'", thunder))!.id;
	await run('INSERT INTO roster (team_id, player_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', sparks, mia, now());

	const dana = await as('coach.dana');
	for (const t of [thunder, sparks]) {
		await registerTeam(dana, div.id, t);
		await decideRegistration(admin, div.id, t, 'accept');
	}
	const lines = await all<{ player_id: string }>(
		"SELECT p.player_id FROM payments p JOIN charges c ON c.id = p.charge_id WHERE c.org_id = ? AND c.division_id IS NULL",
		org.id
	);
	assert.equal(lines.filter((l) => l.player_id === mia).length, 1, 'Mia owes it once, not once per team');
	const players = await all<{ player_id: string }>(
		`SELECT DISTINCT r.player_id FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id IN (?, ?)
		 AND EXISTS (SELECT 1 FROM users u WHERE u.household_id = p.household_id AND u.player_id IS NULL)`,
		thunder,
		sparks
	);
	assert.equal(lines.length, players.length, 'every player with a family is asked once');

	// Ana sees it in her payments, at the price plus fees.
	const ana = await as('ana');
	const due = (await myPayments(ana)).due.find((l) => l.from === 'Fee Test League');
	assert.ok(due && due.amountCents > 4000);

	// Syncing again (hourly job, another roster change) asks nobody twice.
	await syncTeamPlayerFees(sparks);
	await syncOrgPlayerFees(org.id);
	assert.equal((await all("SELECT 1 FROM payments p JOIN charges c ON c.id = p.charge_id WHERE c.org_id = ? AND c.division_id IS NULL", org.id)).length, lines.length);

	// Admins see who has paid; organization (team) fee totals don't include it.
	const view = await orgPlayerFee(admin, org.id);
	assert.equal(view.charge?.totals.lines, lines.length);
	assert.equal((await orgPlayerFee(ana, org.id)).charge, null, 'families only see the price');

	// The period lapses: a new one asks everyone still playing again.
	await run("UPDATE charges SET covers_until = ? WHERE org_id = ? AND kind = 'registration' AND division_id IS NULL", days(-1), org.id);
	await setOrgPlayerFee(admin, org.id, { feeCents: 4500, until: days(400) });
	const renewed = await all<{ amount_cents: number }>(
		"SELECT p.amount_cents FROM payments p JOIN charges c ON c.id = p.charge_id WHERE c.org_id = ? AND c.division_id IS NULL AND c.covers_until > ?",
		org.id,
		now()
	);
	assert.equal(renewed.length, lines.length);
	assert.ok(renewed.every((l) => Number(l.amount_cents) === 4500));
});

test('RSVPs close once an event starts', async () => {
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const evId = (await get<{ id: string }>('SELECT id FROM events WHERE team_id = ? ORDER BY starts_at DESC LIMIT 1', thunder))!.id;
	await run('UPDATE events SET starts_at = ?, ends_at = ? WHERE id = ?', days(-0.01), days(0.05), evId);
	const ev = (await listEvents(ana, { scope: 'all', from: days(-1), to: days(1) })).find((e) => e.id === evId)!;
	assert.ok(ev.players.length && ev.players.every((p) => !p.canRsvp), 'no RSVP once it has started');
	await assert.rejects(setRsvp(ana, evId, ev.players[0].id, 'yes'), ApiError);
});
