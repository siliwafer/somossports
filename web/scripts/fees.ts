/**
 * Our processing fee: what Somos Sports adds to each payment on top of the
 * price a coach or organization sets (they never see it).
 *
 *   npm run fees                        show the default and every override
 *   npm run fees -- org <id|slug> 2.5   set an organization's rate (percent)
 *   npm run fees -- team <id> 0         set a team's rate (0 = no fee from us)
 *   npm run fees -- org <id|slug> clear go back to the default
 *
 * The default is PLATFORM_FEE_PERCENT (3 if unset). A team's rate wins over
 * its organization's. New rates apply to payments asked for from now on;
 * what families have already been shown doesn't change.
 */
import { all, get, run, closeDb } from '../src/lib/server/db.ts';
import { defaultFeePercent, grossUp } from '../src/lib/server/payments.ts';

const [kind, who, value] = process.argv.slice(2);

async function main() {
	if (!kind) {
		console.log(`Default: ${defaultFeePercent()}% (PLATFORM_FEE_PERCENT). On an $85 price a family pays $${(grossUp(8500, defaultFeePercent()).charged / 100).toFixed(2)}.`);
		const orgs = await all<{ id: string; name: string; slug: string | null; fee_percent: number }>('SELECT id, name, slug, fee_percent FROM organizations WHERE fee_percent IS NOT NULL ORDER BY name');
		const teams = await all<{ id: string; name: string; fee_percent: number }>('SELECT id, name, fee_percent FROM teams WHERE fee_percent IS NOT NULL ORDER BY name');
		for (const o of orgs) console.log(`  org  ${o.name} (${o.slug ?? o.id}): ${o.fee_percent}%`);
		for (const t of teams) console.log(`  team ${t.name} (${t.id}): ${t.fee_percent}%`);
		if (!orgs.length && !teams.length) console.log('  No overrides.');
		return;
	}
	if ((kind !== 'org' && kind !== 'team') || !who || value === undefined) throw new Error('Usage: npm run fees -- org|team <id> <percent|clear>');
	const rate = value === 'clear' ? null : Number(value);
	if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 20)) throw new Error('Percent must be between 0 and 20');
	const row =
		kind === 'org'
			? await get<{ id: string; name: string }>('SELECT id, name FROM organizations WHERE id = ? OR slug = ?', who, who)
			: await get<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id = ?', who);
	if (!row) throw new Error(`No ${kind} ${who}`);
	await run(`UPDATE ${kind === 'org' ? 'organizations' : 'teams'} SET fee_percent = ? WHERE id = ?`, rate, row.id);
	console.log(`${row.name}: ${rate === null ? `back to the default (${defaultFeePercent()}%)` : `${rate}%`}`);
}

main()
	.catch((err) => {
		console.error(err instanceof Error ? err.message : err);
		process.exitCode = 1;
	})
	.finally(() => closeDb());
