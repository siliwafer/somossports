import { api, clientIp, origin } from '#lib/server/api.ts';
import { sendVerification } from '#lib/server/accounts.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';

/** Re-send the email-verification link to the signed-in user. */
export const POST = api(async (event) => {
	await limit(`email:ip:${clientIp(event)}`, LIMITS.emailPerIp);
	await limit(`email:addr:${event.user.email}`, LIMITS.emailPerAddress);
	return sendVerification(event.user, origin(event.url));
});
