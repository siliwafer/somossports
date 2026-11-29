import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb, now } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createTeamCharge, startCheckout } from '../src/lib/server/payments.ts';
import { payoutAccount, startOnboarding, sweepPayouts, chargeRefunded, canManagePayee } from '../src/lib/server/payouts.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const base = 'http://localhost:5173';

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

/** A team with a head coach and a family on the roster who can pay: the same one for every test. */
let picked: { team_id: string; user_id: string } | null = null;
async function setup() {
	// No payouts yet and not in a club, so the demo data's own payments don't count here.
	const t = (picked ??= await get<{ team_id: string; user_id: string }>(
		`SELECT s.team_id, s.user_id FROM team_staff s WHERE s.role = 'coach'
		 AND NOT EXISTS (SELECT 1 FROM payout_transfers x WHERE x.payee_kind = 'team' AND x.payee_id = s.team_id)
		 AND NOT EXISTS (SELECT 1 FROM teams t WHERE t.id = s.team_id AND t.club_id IS NOT NULL)
		 AND EXISTS (SELECT 1 FROM roster r JOIN players p ON p.id = r.player_id JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = s.team_id)
		 ORDER BY s.team_id LIMIT 1`
	) ?? null)!;
	const coach = (await loadUser(t.user_id))!;
	const guardian = (await get<{ id: string }>(
		'SELECT u.id FROM roster r JOIN players p ON p.id = r.player_id JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = ? ORDER BY u.id LIMIT 1',
		t.team_id
	))!;
	return { teamId: t.team_id, coach, parent: (await loadUser(guardian.id))! };
}

async function payOne(coach: Awaited<ReturnType<typeof as>>, parent: Awaited<ReturnType<typeof as>>, teamId: string, title: string, cents: number) {
	const charge = await createTeamCharge(coach, teamId, { kind: 'dues', title, amountCents: cents });
	const line = charge.lines.find((l) => l.householdId === parent.householdId)!;
	await startCheckout(parent, line.id, base);
	return line.id;
}

test('payouts: card payments wait for the team to connect, then go out at the price', async () => {
	const { teamId, coach, parent } = await setup();
	const lineId = await payOne(coach, parent, teamId, 'Payout dues', 8500);

	const t = await get<{ status: string; amount_cents: number; payee_kind: string; payee_id: string }>("SELECT * FROM payout_transfers WHERE source_kind = 'payment' AND source_id = ?", lineId);
	assert.equal(t?.status, 'held', 'nowhere to send it yet');
	assert.equal(Number(t?.amount_cents), 8500, 'the price, not what the family was charged');
	assert.equal(t?.payee_kind, 'team');

	// Families can't see or connect the team's payouts.
	await assert.rejects(payoutAccount(parent, 'team', teamId), ApiError);
	await assert.rejects(startOnboarding(parent, 'team', teamId, base), ApiError);

	let acct = await payoutAccount(coach, 'team', teamId);
	assert.equal(acct.status, 'none');
	assert.equal(acct.canManage, true);
	assert.ok(acct.heldCents >= 8500);

	// The coach gets told once that money is waiting.
	const notes = await all<{ title: string }>("SELECT title FROM notifications WHERE user_id = ? AND title LIKE '%payouts%'", coach.id);
	assert.equal(notes.length, 1);

	const { url } = await startOnboarding(coach, 'team', teamId, base);
	assert.ok(url.includes(`/teams/${teamId}`));
	acct = await payoutAccount(coach, 'team', teamId);
	assert.equal(acct.status, 'ready');
	assert.equal(acct.heldCents, 0, 'connecting sends what was waiting');
	assert.ok(acct.sentCents >= 8500);

	// From now on it goes straight out.
	const next = await payOne(coach, parent, teamId, 'Payout dues 2', 1200);
	assert.equal((await get<{ status: string }>("SELECT status FROM payout_transfers WHERE source_id = ?", next))?.status, 'sent');
});

test('payouts: a team without its own account is paid through its club', async () => {
	const club = await get<{ id: string; user_id: string }>("SELECT club_id id, user_id FROM club_roles WHERE role = 'owner' LIMIT 1");
	assert.ok(club, 'the seed has a club owner');
	const team = (await get<{ team_id: string; user_id: string }>(
		`SELECT s.team_id, s.user_id FROM team_staff s JOIN teams t ON t.id = s.team_id WHERE t.club_id = ? AND s.role = 'coach'
		 AND NOT EXISTS (SELECT 1 FROM payout_accounts a WHERE a.payee_kind = 'team' AND a.payee_id = s.team_id)
		 AND EXISTS (SELECT 1 FROM roster r JOIN players p ON p.id = r.player_id JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = s.team_id) LIMIT 1`,
		club!.id
	))!;
	assert.ok(team, 'a club team with families');
	const coach = (await loadUser(team.user_id))!;
	const parent = (await loadUser((await get<{ id: string }>('SELECT u.id FROM roster r JOIN players p ON p.id = r.player_id JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = ? LIMIT 1', team.team_id))!.id))!;
	const owner = (await loadUser(club!.user_id))!;
	assert.ok(await canManagePayee(owner, 'club', club!.id));

	const lineId = await payOne(coach, parent, team.team_id, 'Club team dues', 5000);
	assert.equal((await payoutAccount(owner, 'club', club!.id)).heldCents >= 5000, true, 'the club sees what its teams are waiting on');
	await startOnboarding(owner, 'club', club!.id, base);
	const t = await get<{ status: string; recipient_kind: string }>("SELECT status, recipient_kind FROM payout_transfers WHERE source_id = ?", lineId);
	assert.deepEqual({ ...t }, { status: 'sent', recipient_kind: 'club' });
	const teamView = await payoutAccount(coach, 'team', team.team_id);
	assert.equal(teamView.viaClub?.status, 'ready');
	assert.equal(teamView.recent.find((r) => r.title.startsWith('Club team dues'))?.recipient, teamView.viaClub?.name);
});

test('payouts: refunds take back the payee’s share; ticket money waits for the event', async () => {
	const { teamId, coach, parent } = await setup();
	const lineId = await payOne(coach, parent, teamId, 'Refund dues', 4000);
	await run("UPDATE payout_transfers SET stripe_charge_id = 'ch_x' WHERE source_id = ?", lineId);
	await chargeRefunded({ id: 'ch_x', amount: 4500, amount_refunded: 2250, payment_intent: null });
	let t = (await get<{ status: string; reversed_cents: number }>('SELECT status, reversed_cents FROM payout_transfers WHERE source_id = ?', lineId))!;
	assert.equal(Number(t.reversed_cents), 2000, 'half refunded, half of the price back');
	assert.equal(t.status, 'sent');
	await chargeRefunded({ id: 'ch_x', amount: 4500, amount_refunded: 4500, payment_intent: null });
	t = (await get<{ status: string; reversed_cents: number }>('SELECT status, reversed_cents FROM payout_transfers WHERE source_id = ?', lineId))!;
	assert.deepEqual({ status: t.status, reversed: Number(t.reversed_cents) }, { status: 'reversed', reversed: 4000 });

	// A held transfer whose hold hasn't passed isn't swept.
	await run(
		"INSERT INTO payout_transfers (id, source_kind, source_id, payee_kind, payee_id, title, amount_cents, hold_until, created_at) VALUES ('ptr_hold', 'ticket_order', 'tko_fake', 'team', ?, 'Tickets', 1000, ?, ?)",
		teamId,
		new Date(Date.now() + 86400_000).toISOString(),
		now()
	);
	await sweepPayouts();
	assert.equal((await get<{ status: string }>("SELECT status FROM payout_transfers WHERE id = 'ptr_hold'"))?.status, 'held');
	await run("UPDATE payout_transfers SET hold_until = ? WHERE id = 'ptr_hold'", new Date(Date.now() - 1000).toISOString());
	await sweepPayouts();
	assert.equal((await get<{ status: string }>("SELECT status FROM payout_transfers WHERE id = 'ptr_hold'"))?.status, 'sent');
});
