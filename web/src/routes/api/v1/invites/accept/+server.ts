import { api, clientIp } from '#lib/server/api.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import { acceptInvite } from '#lib/server/teams.ts';

export const POST = api(async (event) => {
	await limit(`invite:ip:${clientIp(event)}`, LIMITS.invitePerIp);
	const { user, body } = event;
	return acceptInvite(user, String(body.code ?? ''), body.playerIds ?? []);
});
