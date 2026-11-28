import { renderFeed } from '#lib/server/calendar.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import type { RequestHandler } from './$types';

/** The private iCal feed behind every webcal:// link. No login: the token is the secret. */
export const GET: RequestHandler = async ({ params }) => {
	const token = params.file.replace(/\.ics$/, '');
	try {
		await limit(`feed:${token.slice(0, 64)}`, LIMITS.feedPerToken);
	} catch {
		return new Response('Too many requests', { status: 429, headers: { 'retry-after': '600' } });
	}
	const feed = await renderFeed(token);
	if (!feed) return new Response('Calendar not found', { status: 404 });
	return new Response(feed.ics, {
		headers: {
			'content-type': 'text/calendar; charset=utf-8',
			'content-disposition': `inline; filename="somossports.ics"`,
			'cache-control': 'private, max-age=300'
		}
	});
};
