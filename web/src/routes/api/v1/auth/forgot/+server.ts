import { api, clientIp, origin } from '#lib/server/api.ts';
import { requestPasswordReset } from '#lib/server/accounts.ts';
import { normalizeEmail } from '#lib/server/auth.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';

/** Body: { email }. Always answers the same way, whether or not the account exists. */
export const POST = api(async (event) => {
	const email = normalizeEmail(String(event.body.email ?? ''));
	await limit(`email:ip:${clientIp(event)}`, LIMITS.emailPerIp);
	await limit(`email:addr:${email}`, LIMITS.emailPerAddress);
	await requestPasswordReset(email, origin(event.url)).catch((err) => console.error('[forgot]', err));
	return { ok: true };
}, { public: true });
