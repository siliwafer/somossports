import { renderFeed } from '#lib/server/calendar.ts';
import type { RequestHandler } from './$types';

/** The private iCal feed behind every webcal:// link. No login: the token is the secret. */
export const GET: RequestHandler = ({ params }) => {
	const token = params.file.replace(/\.ics$/, '');
	const feed = renderFeed(token);
	if (!feed) return new Response('Calendar not found', { status: 404 });
	return new Response(feed.ics, {
		headers: {
			'content-type': 'text/calendar; charset=utf-8',
			'content-disposition': `inline; filename="teamledger.ics"`,
			'cache-control': 'private, max-age=300'
		}
	});
};
