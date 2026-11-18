import { api, clientIp } from '#lib/server/api.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import { previewInvite } from '#lib/server/teams.ts';

export const GET = api(async (event) => {
	await limit(`invite:ip:${clientIp(event)}`, LIMITS.invitePerIp);
	return previewInvite(event.params.code!);
}, { public: true });
