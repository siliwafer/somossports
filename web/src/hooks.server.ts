import type { Handle } from '@sveltejs/kit/hooks';
import { SESSION_COOKIE, userForToken } from '#lib/server/auth.ts';
import { startPushWorker } from '#lib/server/push.ts';

startPushWorker();

export const handle: Handle = async ({ event, resolve }) => {
	// Native apps send a bearer token; the web app uses an httpOnly cookie.
	const header = event.request.headers.get('authorization');
	const token = header?.startsWith('Bearer ') ? header.slice(7) : (event.cookies.get(SESSION_COOKIE) ?? null);
	event.locals.token = token;
	event.locals.user = token ? userForToken(token) : null;
	return resolve(event);
};
