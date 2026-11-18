import { api, origin } from '#lib/server/api.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import { createPlayerLogin, removePlayerLogin } from '#lib/server/households.ts';

/**
 * Body: { email, password, parentalConsent? }. 13+: the login is created now.
 * Under 13: the guardian is emailed a consent request; the player comes back
 * with consentPending = true and the login is created once they confirm.
 */
export const POST = api(async (event) => {
	await limit(`email:addr:${event.user.email}`, LIMITS.emailPerAddress);
	return createPlayerLogin(event.user, event.params.id!, event.body as any, origin(event.url));
});
export const DELETE = api(({ user, params }) => removePlayerLogin(user, params.id!));
