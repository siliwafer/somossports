import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { signup } from '../src/lib/server/accounts.ts';
import { createHouseholdInvite, removeGuardian, leaveHousehold, cancelHouseholdInvites } from '../src/lib/server/households.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(who.includes('@') ? who : `${who}@demo.somossports.com`))!.id))!;
const ORIGIN = 'https://app.example';

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('a co-guardian invite works once, the family hears who joined, and guardians can be removed', async () => {
	const ana = await as('ana');
	const { code } = await createHouseholdInvite(ana);
	const gran = await signup({ name: 'Rosa Rivera', email: 'rosa.rivera@example.com', password: 'correct horse battery', inviteCode: code, acceptTerms: true }, ORIGIN);
	assert.equal(gran.householdId, ana.householdId);
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND title LIKE 'Rosa Rivera joined%'", ana.id), 'the family hears');
	await assert.rejects(signup({ name: 'Stranger', email: 'stranger@example.com', password: 'correct horse battery', inviteCode: code, acceptTerms: true }, ORIGIN), /not valid/, 'used up');

	// Taken out: Rosa keeps a login but no longer sees the kids.
	await removeGuardian(ana, gran.id);
	const rosa = (await loadUser(gran.id))!;
	assert.notEqual(rosa.householdId, ana.householdId);
	assert.equal((await all('SELECT 1 FROM players WHERE household_id = ?', rosa.householdId)).length, 0);
	await assert.rejects(removeGuardian(rosa, ana.id), /not found/i, 'not from outside the family');

	// Unused invites can be cancelled.
	const second = await createHouseholdInvite(ana);
	await cancelHouseholdInvites(ana);
	assert.ok(!(await get('SELECT 1 FROM invites WHERE code = ?', second.code)));

	// The last guardian with kids can't walk away from them; one of two can.
	const marco = await as('marco');
	await leaveHousehold(marco);
	assert.notEqual((await loadUser(marco.id))!.householdId, ana.householdId);
	await assert.rejects(leaveHousehold(await as('ana')), /only guardian/);
});
