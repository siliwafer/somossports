import { api, clientIp } from '#lib/server/api.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import { acceptLink } from '#lib/server/links.ts';

/** Body: { matches?: { [importedPlayerId]: yourPlayerId | null } }. Links the family to your account. */
export const POST = api(async (event) => {
	await limit(`invite:ip:${clientIp(event)}`, LIMITS.invitePerIp);
	return acceptLink(event.user, event.params.code!, event.body);
});
