import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail, issueToken } from '../src/lib/server/auth.ts';
import { outbox } from '../src/lib/server/email.ts';
import { signup, confirmEmail } from '../src/lib/server/accounts.ts';
import { acceptInvite } from '../src/lib/server/teams.ts';
import { createImport, addTyped, applyFile, importScopes } from '../src/lib/server/imports.ts';
import { listLinks, previewLink, acceptLink, declineLink, sendLink, updateLink, sendAllLinks } from '../src/lib/server/links.ts';
import { needsAnswer } from '../src/lib/server/roles.ts';
import type { RosterRow } from '../src/lib/types.ts';

process.env.NODE_ENV = 'test';
delete process.env.ANTHROPIC_API_KEY;
const ORIGIN = 'https://app.example';
const as = async (who: string) => (await loadUser((await findUserByEmail(who.includes('@') ? who : `${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const row = (firstName: string, lastName: string, birthdate: string, guardianEmail: string | null, guardianName: string | null = null, jersey: string | null = null): RosterRow =>
	({ firstName, lastName, birthdate, jersey, position: null, guardianName, guardianEmail, guardianPhone: null, notes: null }) as RosterRow;

async function importRoster(coach: string, team: string, rows: RosterRow[], invite = true) {
	const u = await as(coach);
	const tid = await teamId(team);
	const imp = await createImport(u, { scopeKind: 'team', scopeId: tid, title: 'Roster' });
	const p = await addTyped(u, imp.id, 'roster');
	const f = p.files.at(-1)!;
	await applyFile(u, f.id, { teamId: tid, proposal: { kind: 'roster', rows }, invite }, ORIGIN);
	return { coach: u, tid, links: (await listLinks(u, tid, ORIGIN)).links };
}
const codeIn = (text: string) => text.match(/\/link\/([A-Z0-9-]+)/)![1];

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('only coaches, clubs and organizations import; parents don’t', async () => {
	const ana = await as('ana');
	assert.equal((await importScopes(ana)).length, 0);
	const dana = await as('coach.dana');
	assert.ok((await importScopes(dana)).some((s) => s.kind === 'team'));
});

test('a new parent signs up from the emailed link; the kids arrive once they confirm that email, and nobody else can use it', async () => {
	const before = outbox.length;
	const { coach, tid, links } = await importRoster('coach.dana', 'Bayside Thunder U12G', [
		row('Ivy', 'Newfam', '2014-04-04', 'kim.newfam@example.com', 'Kim Newfam', '9'),
		row('Ike', 'Newfam', '2016-05-05', 'kim.newfam@example.com')
	]);
	const link = links.find((l) => l.guardianEmail === 'kim.newfam@example.com')!;
	assert.equal(link.status, 'invited');
	assert.deepEqual(link.players.map((p) => p.firstName).sort(), ['Ike', 'Ivy']);
	const mail = outbox.slice(before).find((m) => m.to === 'kim.newfam@example.com')!;
	const code = codeIn(mail.text);
	assert.equal(code, link.code);

	// Signed out, the link shows first names only.
	const peek = await previewLink(null, code);
	assert.equal(peek.teamName, 'Bayside Thunder U12G');
	assert.ok(peek.players.every((p) => p.lastName === '' && p.birthdate === ''));

	// Someone else who got hold of the link can't use it, even after confirming their email.
	const other = await signup({ name: 'Not Kim', email: 'someone.else@example.com', password: 'correct horse battery', inviteCode: code, acceptTerms: true }, ORIGIN);
	await confirmEmail(await issueToken(other.id, 'verify_email', { email: other.email }));
	await assert.rejects(acceptLink((await loadUser(other.id))!, code), /different email/);
	assert.equal((await all('SELECT 1 FROM players WHERE household_id = ?', other.householdId)).length, 0);

	// Kim signs up from it; the kids arrive once Kim confirms the address it was sent to.
	let kim = await signup({ name: 'Kim Newfam', email: 'kim.newfam@example.com', password: 'correct horse battery', inviteCode: code, acceptTerms: true }, ORIGIN);
	assert.equal((await all('SELECT 1 FROM players WHERE household_id = ?', kim.householdId)).length, 0, 'nothing until the email is confirmed');
	await confirmEmail(await issueToken(kim.id, 'verify_email', { email: kim.email }));
	kim = (await loadUser(kim.id))!;
	const kids = await all<{ first_name: string }>('SELECT first_name FROM players WHERE household_id = ? ORDER BY first_name', kim.householdId);
	assert.deepEqual(kids.map((k) => k.first_name), ['Ike', 'Ivy']);
	const after = (await listLinks(coach, tid, ORIGIN)).links.find((l) => l.id === link.id)!;
	assert.equal(after.status, 'linked');
	assert.equal(after.linkedName, 'Kim Newfam');
	assert.ok(!(await get('SELECT 1 FROM invites WHERE code = ?', code)), 'the code stops working once linked');
});

test('signing up in the app without the link links the family once the email is confirmed', async () => {
	await importRoster('coach.dana', 'Bayside Thunder U12G', [row('Rex', 'Applink', '2014-07-07', 'lee.applink@example.com')]);
	const lee = await signup({ name: 'Lee Applink', email: 'Lee.Applink@example.com', password: 'correct horse battery', acceptTerms: true }, ORIGIN);
	assert.equal((await all('SELECT 1 FROM players WHERE household_id = ?', lee.householdId)).length, 0, 'nothing links before the email is confirmed');
	assert.equal((await needsAnswer(lee)).needs.filter((n) => n.kind === 'family_link').length, 0);
	await confirmEmail(await issueToken(lee.id, 'verify_email', { email: lee.email }));
	const fresh = (await loadUser(lee.id))!;
	const kids = await all<{ first_name: string }>('SELECT first_name FROM players WHERE household_id = ?', fresh.householdId);
	assert.deepEqual(kids.map((k) => k.first_name), ['Rex']);
});

test('a parent with an account confirms which kid is theirs, and the two become one', async () => {
	const ana = await as('ana');
	const mia = (await get<{ id: string; birthdate: string }>("SELECT id, birthdate FROM players WHERE first_name = 'Mia' AND household_id = ?", ana.householdId))!;
	const { coach, tid, links } = await importRoster('coach.dana', 'Bayside Sparks U9G', [
		row('Mia', 'Rivera', mia.birthdate, 'ana@demo.somossports.com', 'Ana Rivera', '4'),
		row('Nico', 'Rivera', '2019-01-01', 'ana@demo.somossports.com')
	]);
	const link = links.find((l) => l.guardianEmail === 'ana@demo.somossports.com')!;
	// Ana sees it under Needs you, and in-app.
	const need = (await needsAnswer(ana)).needs.find((n) => n.kind === 'family_link')!;
	assert.equal(need.href, `/link/${link.code}`);
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND kind = 'family_link'", ana.id));

	const pv = await previewLink(ana, link.code);
	const importedMia = pv.players.find((p) => p.firstName === 'Mia')!;
	const importedNico = pv.players.find((p) => p.firstName === 'Nico')!;
	assert.equal(pv.suggested[importedMia.id], mia.id, 'same name and birthday is suggested');
	assert.equal(pv.suggested[importedNico.id], null);

	// Someone else can't turn it down.
	await assert.rejects(declineLink(await as('wei'), link.code), /Only the person/);

	await acceptLink(ana, link.code, { matches: pv.suggested });
	assert.ok(!(await get('SELECT 1 FROM players WHERE id = ?', importedMia.id)), 'the imported copy of Mia is gone');
	const r = await get<{ jersey: string }>('SELECT jersey FROM roster WHERE team_id = ? AND player_id = ?', tid, mia.id);
	assert.equal(r?.jersey, '4', 'Mia herself is on the team, with the imported jersey');
	assert.equal((await get<{ household_id: string }>('SELECT household_id FROM players WHERE id = ?', importedNico.id))!.household_id, ana.householdId, 'Nico joined the Rivera household');
	const after = (await listLinks(coach, tid, ORIGIN)).links.find((l) => l.id === link.id)!;
	assert.equal(after.status, 'linked');
	assert.deepEqual(after.players.map((p) => p.firstName).sort(), ['Mia', 'Nico'], 'only the imported kids, not the whole household');
	assert.equal((await needsAnswer(ana)).needs.filter((n) => n.kind === 'family_link').length, 0);
	// Opening it again is harmless.
	await acceptLink(ana, link.code, {});
});

test('coaches fix emails, resend, and see who still needs inviting', async () => {
	const { coach, tid, links } = await importRoster(
		'coach.dana',
		'Bayside Thunder U12G',
		[row('Ora', 'Later', '2014-08-08', null, 'Sam Later'), row('Pia', 'Typo', '2014-09-09', 'pia.typo@exmaple.com')],
		false
	);
	const ora = links.find((l) => l.players[0].firstName === 'Ora')!;
	const pia = links.find((l) => l.players[0].firstName === 'Pia')!;
	assert.equal(ora.status, 'unsent');
	assert.ok((await needsAnswer(coach)).needs.some((n) => n.kind === 'families' && n.href === `/teams/${tid}/families`));
	await assert.rejects(sendLink(coach, ora.id, ORIGIN), /Add an email/);
	await assert.rejects(updateLink(coach, ora.id, { guardianEmail: 'not an email' }, ORIGIN), /valid email/);
	await updateLink(coach, ora.id, { guardianEmail: 'sam.later@example.com' }, ORIGIN);
	const res = await sendAllLinks(coach, tid, ORIGIN);
	assert.equal(res.sent, 2);
	await assert.rejects(sendLink(coach, pia.id, ORIGIN), /few minutes/);
	// A corrected address goes back to "not sent yet".
	const fixed = await updateLink(coach, pia.id, { guardianEmail: 'pia.typo@example.com' }, ORIGIN);
	assert.equal(fixed.status, 'unsent');
	assert.notEqual(fixed.code, pia.code, 'a new address gets a new link');
	await assert.rejects(previewLink(null, pia.code), /isn’t valid|expired/, 'the one sent to the wrong address stops working');
	// Parents can't see a team's families.
	await assert.rejects(listLinks(await as('ana'), tid, ORIGIN), /Only coaches/);
});

test('a family code typed into Join with an invite code links too', async () => {
	const { links } = await importRoster('coach.dana', 'Bayside Thunder U12G', [row('Quin', 'Typed', '2014-10-10', null)], false);
	const marco = await as('marco');
	await acceptInvite(marco, links.find((l) => l.players[0]?.firstName === 'Quin')!.code);
	assert.equal((await get<{ household_id: string }>("SELECT household_id FROM players WHERE first_name = 'Quin'"))!.household_id, marco.householdId);
});

test('dues charged after an import survive when a parent with kids links the family', async () => {
	const { createTeamCharge } = await import('../src/lib/server/payments.ts');
	const wei = await as('wei');
	const { coach, tid, links } = await importRoster('coach.dana', 'Bayside Sparks U9G', [row('Lin', 'Chen', '2018-02-02', 'wei@demo.somossports.com', 'Wei Chen')], false);
	const link = links.find((l) => l.players[0]?.firstName === 'Lin')!;
	const lin = (await get<{ id: string; household_id: string }>("SELECT id, household_id FROM players WHERE first_name = 'Lin' AND last_name = 'Chen'"))!;
	await createTeamCharge(coach, tid, { kind: 'dues', title: 'Winter dues', amountCents: 4000 });
	const before = await all<{ id: string }>("SELECT p.id FROM payments p JOIN charges c ON c.id = p.charge_id WHERE c.title = 'Winter dues' AND p.household_id = ?", lin.household_id);
	assert.equal(before.length, 1);
	assert.ok((await all('SELECT 1 FROM players WHERE household_id = ?', wei.householdId)).length > 0, 'Wei already has kids, so the families merge');
	await acceptLink(wei, link.code, { matches: {} });
	const after = await get<{ household_id: string; status: string }>('SELECT household_id, status FROM payments WHERE id = ?', before[0].id);
	assert.equal(after?.household_id, wei.householdId, 'the dues line moved to the family it now belongs to');
	assert.equal(after?.status, 'due');
});
