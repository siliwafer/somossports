import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail, createSession, sha256 } from '../src/lib/server/auth.ts';
import { needsAnswer } from '../src/lib/server/roles.ts';
import { sendNeedsReminders } from '../src/lib/server/needsreminders.ts';
import { outbox } from '../src/lib/server/email.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const HOUR = 3600_000;

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('needs-you reminders: wait a day, push when there is a phone, email when not, stop after three', async () => {
	const ana = await as('ana');
	assert.ok((await needsAnswer(ana)).needs.length > 0, 'the seed leaves Ana things to answer');
	await run('DELETE FROM devices WHERE user_id = ?', ana.id);
	const t0 = Date.now();
	const go = (h: number) => sendNeedsReminders({ at: t0 + h * HOUR, force: true, userIds: [ana.id] });
	const reminders = async () => (await all<{ id: string }>("SELECT id FROM notifications WHERE user_id = ? AND kind = 'needs_reminder'", ana.id)).length;
	const mails = () => outbox.filter((m) => m.to === ana.email && /waiting on you/.test(m.subject)).length;

	assert.equal(await go(0), 0, 'nothing on the day it first shows up');
	assert.equal(await go(24), 1, 'waiting since yesterday: reminded');
	assert.equal(await reminders(), 1);
	assert.equal(mails(), 1, 'no phone signed in, so it comes by email too');
	assert.equal(await go(48), 0, 'not two days running');
	const session = await createSession(ana.id, 'ios');
	await run("INSERT INTO devices (token, user_id, session_hash, platform, environment, updated_at) VALUES ('tok-needs', ?, ?, 'ios', 'sandbox', ?)", ana.id, sha256(session), new Date().toISOString());
	assert.equal(await go(72), 1);
	assert.equal(mails(), 1, 'with the app on a phone it’s a push, not an email');
	assert.ok(await get("SELECT 1 FROM push_outbox WHERE device_token = 'tok-needs'"));
	await go(120);
	assert.equal(await go(168), 0, 'three reminders per item at most');
	assert.equal(await reminders(), 3);
});

test('needs-you reminders respect the setting and only go out at 5 pm local time', async () => {
	const dana = await as('coach.dana');
	await run('UPDATE users SET notify_reminders = 0 WHERE id = ?', dana.id);
	assert.equal(await sendNeedsReminders({ force: true, userIds: [dana.id] }), 0);
	await run('UPDATE users SET notify_reminders = 1 WHERE id = ?', dana.id);
	// 10:00 in Los Angeles: nobody there is reminded.
	const tenAm = Date.parse('2027-03-03T18:00:00Z');
	assert.equal(await sendNeedsReminders({ at: tenAm, userIds: [dana.id] }), 0);
});

test('the app icon is saved to the account and only known icons are accepted', async () => {
	const { updatePreferences, publicUser } = await import('../src/lib/server/households.ts');
	const grace = await as('grace');
	assert.equal((await publicUser(grace)).appIcon, 'classic', 'everyone starts on the classic icon');
	await updatePreferences(grace, { appIcon: 'soccer' });
	assert.equal((await publicUser(grace)).appIcon, 'soccer');
	await assert.rejects(updatePreferences(grace, { appIcon: '../etc/passwd' }), /Pick one of the app icons/);
	assert.equal((await publicUser(grace)).appIcon, 'soccer');
});
