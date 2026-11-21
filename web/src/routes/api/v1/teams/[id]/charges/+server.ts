import { api } from '#lib/server/api.ts';
import { createTeamCharge, teamCharges } from '#lib/server/payments.ts';

export const GET = api(({ user, params }) => teamCharges(user, params.id!));
/** Coach: ask for dues or split a cost. Body: { kind: 'dues'|'expense', title, amountCents, dueAt?, note? }. */
export const POST = api(({ user, params, body }) => createTeamCharge(user, params.id!, body));
