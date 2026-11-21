import { api } from '#lib/server/api.ts';
import { setEligibility } from '#lib/server/forms.ts';
import { division } from '#lib/server/orgs.ts';

/** Organizer: birthdate window. Body: { bornAfter?, bornBefore? } as YYYY-MM-DD. */
export const PUT = api(async ({ user, params, body }) => {
	await setEligibility(user, params.id!, body);
	return division(user, params.id!);
});
