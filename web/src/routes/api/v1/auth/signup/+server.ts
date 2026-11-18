import { api } from '#lib/server/api.ts';
import { createSession, SESSION_COOKIE } from '#lib/server/auth.ts';
import { signup } from '#lib/server/teams.ts';
import { publicUser } from '#lib/server/households.ts';

export const POST = api(({ body, cookies, request }) => {
	const user = signup(body as any);
	const client = (request.headers.get('x-client') ?? 'web') as 'web' | 'ios' | 'android';
	const token = createSession(user.id, client);
	if (client === 'web') cookies.set(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 86400 });
	return { token, user: publicUser(user) };
}, { public: true });
