import { api, clientIp } from '#lib/server/api.ts';
import { checkCredentials, createSession, normalizeEmail, SESSION_COOKIE } from '#lib/server/auth.ts';
import { ApiError } from '#lib/server/errors.ts';
import { publicUser } from '#lib/server/households.ts';
import { limit, clearLimit, LIMITS } from '#lib/server/ratelimit.ts';
import { sessionCookie, clientKind } from '#lib/server/session.ts';

export const POST = api(async (event) => {
	const { body, cookies } = event;
	const email = normalizeEmail(String(body.email ?? ''));
	await limit(`login:ip:${clientIp(event)}`, LIMITS.loginPerIp);
	await limit(`login:email:${email}`, LIMITS.loginPerEmail);
	const user = await checkCredentials(email, String(body.password ?? ''));
	if (!user) throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect');
	await clearLimit(`login:email:${email}`);
	const client = clientKind(event.request);
	const token = await createSession(user.id, client);
	if (client === 'web') cookies.set(SESSION_COOKIE, token, sessionCookie(event.url));
	return { token, user: await publicUser(user) };
}, { public: true });
