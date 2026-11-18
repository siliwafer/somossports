import { api } from '#lib/server/api.ts';
import { destroySession, SESSION_COOKIE } from '#lib/server/auth.ts';

export const POST = api(async ({ locals, cookies }) => {
	if (locals.token) await destroySession(locals.token);
	cookies.delete(SESSION_COOKIE, { path: '/' });
}, { public: true });
