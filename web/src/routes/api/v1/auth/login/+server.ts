import { api } from '#lib/server/api.ts';
import { checkCredentials, createSession, SESSION_COOKIE } from '#lib/server/auth.ts';
import { ApiError } from '#lib/server/errors.ts';
import { publicUser } from '#lib/server/households.ts';

export const POST = api(({ body, cookies, request }) => {
	const user = checkCredentials(String(body.email ?? ''), String(body.password ?? ''));
	if (!user) throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect');
	const client = (request.headers.get('x-client') ?? 'web') as 'web' | 'ios' | 'android';
	const token = createSession(user.id, client);
	if (client === 'web') cookies.set(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 86400 });
	return { token, user: publicUser(user) };
}, { public: true });
