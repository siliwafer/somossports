import { api, clientIp, origin } from '#lib/server/api.ts';
import { checkResetToken, resetPassword } from '#lib/server/accounts.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';

/** GET ?token= checks a link; POST { token, password } sets the new password and signs out everywhere. */
export const GET = api(async ({ url }) => ({ valid: await checkResetToken(url.searchParams.get('token') ?? '') }), { public: true });

export const POST = api(async (event) => {
	await limit(`login:ip:${clientIp(event)}`, LIMITS.loginPerIp);
	await resetPassword(String(event.body.token ?? ''), String(event.body.password ?? ''), origin(event.url));
	return { ok: true };
}, { public: true });
