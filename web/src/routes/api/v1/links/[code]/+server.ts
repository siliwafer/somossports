import { api, clientIp } from '#lib/server/api.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import { previewLink } from '#lib/server/links.ts';

/** A family link a coach sent: who it's from and which kids. Works signed out (first names only). */
export const GET = api(async (event) => {
	await limit(`invite:ip:${clientIp(event)}`, LIMITS.invitePerIp);
	return previewLink(event.locals.user ?? null, event.params.code!);
}, { public: true });
