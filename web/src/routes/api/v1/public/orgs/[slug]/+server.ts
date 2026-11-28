import type { RequestHandler } from './$types';
import { api } from '#lib/server/api.ts';
import { publicOrg } from '#lib/server/publicpages.ts';

/**
 * Any website may read this (CORS *), so a club's own site can show its schedule.
 * It holds only what the public /l/<slug> page shows, and cookies aren't sent with `*`.
 */
const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, OPTIONS',
	'access-control-allow-headers': 'accept, content-type',
	'access-control-max-age': '86400'
};

const handler = api(({ params }) => publicOrg(params.slug!), { public: true });

/** Anyone: an organization's published schedules, brackets and standings (team names only). */
export const GET: RequestHandler = async (event) => {
	const res = await handler(event);
	for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
	if (res.ok) res.headers.set('cache-control', 'public, max-age=60');
	return res;
};

export const OPTIONS: RequestHandler = () => new Response(null, { status: 204, headers: CORS });
