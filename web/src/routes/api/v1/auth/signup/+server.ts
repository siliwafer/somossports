import { api, clientIp, origin } from '#lib/server/api.ts';
import { createSession, SESSION_COOKIE } from '#lib/server/auth.ts';
import { signup } from '#lib/server/accounts.ts';
import { publicUser } from '#lib/server/households.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import { sessionCookie, clientKind } from '#lib/server/session.ts';

export const POST = api(async (event) => {
	await limit(`signup:ip:${clientIp(event)}`, LIMITS.signupPerIp);
	const user = await signup(event.body as any, origin(event.url));
	const client = clientKind(event.request);
	const token = await createSession(user.id, client);
	if (client === 'web') event.cookies.set(SESSION_COOKIE, token, sessionCookie(event.url));
	return { token, user: await publicUser(user) };
}, { public: true });
