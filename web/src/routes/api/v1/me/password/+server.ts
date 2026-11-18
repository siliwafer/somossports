import { api, clientIp, origin } from '#lib/server/api.ts';
import { changePassword } from '#lib/server/accounts.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';

/** Body: { current, password }. Signs out every other device. */
export const POST = api(async (event) => {
	await limit(`login:ip:${clientIp(event)}`, LIMITS.loginPerIp);
	await changePassword(event.user, String(event.body.current ?? ''), String(event.body.password ?? ''), event.locals.token, origin(event.url));
	return { ok: true };
});
