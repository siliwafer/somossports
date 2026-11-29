import { api, origin } from '#lib/server/api.ts';
import { fixFamilyLink } from '#lib/server/ops.ts';

/** Staff: send a family invite again, optionally to a corrected email. Body: { email? } */
export const POST = api(async ({ user, params, body, url }) => {
	await fixFamilyLink(user, params.id!, body, origin(url));
});
