import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createForm, submitForm, formTodos } from '../src/lib/server/forms.ts';
import { setSubAvailability, availableSubs } from '../src/lib/server/roles.ts';
import { createTeam } from '../src/lib/server/teams.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('waivers are signed by a parent, not by the teen; guardians are still asked', async () => {
	const sam = await as('coach.sam');
	const leo = await as('leo');
	const ana = await as('ana');
	const form = await createForm(sam, { teamId: await teamId('Harbor Hawks U14B') }, { kind: 'waiver' });
	assert.ok(!(await formTodos(leo)).some((t) => t.form.id === form.id), 'not on the teen’s list');
	await assert.rejects(submitForm(leo, form.id, { playerId: leo.playerId!, answers: {}, signedName: 'Leo Rivera' }), /parent or guardian signs/);
	assert.ok((await formTodos(ana)).some((t) => t.form.id === form.id && t.playerId === leo.playerId), 'a guardian is asked');
});

test('one waiver per league, however many times it’s tapped', async () => {
	const admin = await as('rec.admin');
	const league = (await get<{ id: string }>("SELECT l.id FROM leagues l JOIN organizations o ON o.id = l.org_id WHERE o.name = 'San Mateo Parks & Rec' LIMIT 1"))!.id;
	const a = await createForm(admin, { leagueId: league }, { kind: 'waiver', title: 'League waiver' });
	const b = await createForm(admin, { leagueId: league }, { kind: 'waiver', title: 'League waiver' });
	assert.equal(a.id, b.id);
});

test('kids available to sub are only shown to coaches nearby (their club or league), with a last initial', async () => {
	const ana = await as('ana');
	const leo = await as('leo');
	await setSubAvailability(ana, { available: true, playerId: leo.playerId!, sports: ['basketball'], city: 'San Mateo' });
	// A brand-new team anywhere: no kids in the list.
	const stranger = await as('grace');
	const theirs = await createTeam(stranger, { name: 'Pop-up Hoops', sport: 'basketball', season: 'Winter 2026' });
	const seen = await availableSubs(stranger, theirs.id);
	assert.ok(!seen.some((s) => s.playerId === leo.playerId), 'not to an unrelated new team');
	assert.ok(seen.every((s) => s.age >= 18 || !/ \\w{2,}$/.test(s.name)));
});
