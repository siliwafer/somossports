import { api } from '#lib/server/api.ts';
import { setDivisionFee } from '#lib/server/payments.ts';
import { division } from '#lib/server/orgs.ts';

/** Organizer: the registration fee teams owe when accepted. Body: { feeCents } (null for free). */
export const PUT = api(async ({ user, params, body }) => {
	await setDivisionFee(user, params.id!, body.feeCents);
	return division(user, params.id!);
});
