import { error, json } from '@sveltejs/kit';
import { dev } from '$app/env';
import { devToolsOn, reseedState } from '#lib/server/devtools.ts';

/** How the last demo reseed went. Open while it runs (everyone, the starter included, is signed out by it). */
export const GET = () => {
	if (!dev && !devToolsOn()) error(404, 'Not found');
	return json({ ...reseedState });
};
