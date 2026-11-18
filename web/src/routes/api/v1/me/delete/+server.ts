import { api, clientIp } from '#lib/server/api.ts';
import { deleteAccount } from '#lib/server/accounts.ts';
import { SESSION_COOKIE } from '#lib/server/auth.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';

/** Body: { password }. Permanently deletes the account; see deleteAccount for what goes with it. */
export const POST = api(async (event) => {
	await limit(`login:ip:${clientIp(event)}`, LIMITS.loginPerIp);
	await deleteAccount(event.user, String(event.body.password ?? ''));
	event.cookies.delete(SESSION_COOKIE, { path: '/' });
	return { ok: true };
});
