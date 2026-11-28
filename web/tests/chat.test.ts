import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createDirect, sendMessage, listMessages } from '../src/lib/server/chat.ts';
import { createForm, remindForm } from '../src/lib/server/forms.ts';
import { removeStaff } from '../src/lib/server/teams.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('a coach taken off the team can’t keep messaging its teens', async () => {
	const sam = await as('coach.sam');
	const leo = await as('leo');
	const dm = await createDirect(sam, [leo.id]);
	await sendMessage(sam, dm.id, 'See you at practice');
	const hawks = await teamId('Harbor Hawks U14B');
	// Another coach joins so Sam can be removed.
	await run("INSERT INTO team_staff (team_id, user_id, role) VALUES (?, (SELECT id FROM users WHERE email = 'coach.dana@demo.somossports.com'), 'coach')", hawks);
	await removeStaff(await as('coach.dana'), hawks, sam.id);
	await assert.rejects(sendMessage(sam, dm.id, 'Still there?'), /no longer on a team/);
	// Leo's parent can still write in it.
	await sendMessage(await as('ana'), dm.id, 'Thanks, coach.');
	assert.ok((await listMessages(await as('ana'), dm.id)).some((m) => m.body === 'Thanks, coach.'));
});

test('a club director’s reminder posts in the team room without failing', async () => {
	const director = await as('director');
	const thunder = await teamId('Bayside Thunder U12G');
	const form = await createForm(await as('coach.dana'), { teamId: thunder }, { kind: 'waiver' });
	const res = await remindForm(director, form.id, { chat: true }, 'https://app.example');
	assert.equal(res.posted, true);
	assert.ok(res.people > 0);
});
