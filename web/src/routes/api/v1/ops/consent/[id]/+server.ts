import { api, origin } from '#lib/server/api.ts';
import { resendConsent } from '#lib/server/ops.ts';

/** Staff: email the guardian a fresh consent link for this player. */
export const POST = api(async ({ user, params, url }) => {
	await resendConsent(user, params.id!, origin(url));
});
