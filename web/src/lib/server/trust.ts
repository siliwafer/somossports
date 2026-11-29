/**
 * Trust for whoever collects money (organizations and teams), set by Somos Sports staff.
 *  - watch: nothing changes for them; staff see it flagged.
 *  - frozen: payouts to them are held, and nobody can start paying them (dues, registration,
 *    tickets) until staff unfreeze it. Money already paid stays put, ready to refund.
 */
import { get } from './db.ts';
import { badRequest } from './errors.ts';

export type Trust = 'normal' | 'watch' | 'frozen';

export async function payeeFrozen(kind: string, id: string | null | undefined) {
	if (!id) return false;
	if (kind === 'org') return !!(await get("SELECT 1 FROM organizations WHERE id = ? AND trust = 'frozen'", id));
	if (kind === 'team') return !!(await get("SELECT 1 FROM teams WHERE id = ? AND trust = 'frozen'", id));
	return false;
}

/** Before a checkout: a frozen payee takes no new money. */
export async function requireNotFrozen(c: { team_id?: string | null; org_id?: string | null }) {
	if ((await payeeFrozen('org', c.org_id)) || (await payeeFrozen('team', c.team_id)))
		throw badRequest('Payments here are paused while Somos Sports reviews this account. Nothing was charged.');
}
