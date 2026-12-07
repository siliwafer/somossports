import { SITE, SITE_HOST } from '#lib/seo.ts';
import type { RequestHandler } from './$types';

/**
 * The real domain lets crawlers into the public pages only; development and
 * preview hosts keep every crawler out.
 */
export const GET: RequestHandler = ({ request, url }) => {
	const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host).split(',')[0].trim().toLowerCase();
	const body =
		host !== SITE_HOST
			? 'User-agent: *\nDisallow: /\n'
			: [
					'User-agent: *',
					'Allow: /$',
					'Allow: /?lang=',
					'Allow: /l/',
					'Allow: /t/',
					'Allow: /privacy',
					'Allow: /terms',
					'Allow: /signup',
					'Allow: /login',
					'Allow: /landing/',
					'Allow: /brand/',
					'Allow: /fonts/',
					'Allow: /_app/',
					'Allow: /media/',
					'Allow: /llms.txt',
					// Search results show the site icon, so crawlers need it too.
					'Allow: /favicon',
					'Allow: /apple-touch-icon.png',
					'Allow: /icons/',
					'Allow: /site.webmanifest',
					// Orders, the signed-in app, email links and the API.
					'Disallow: /t/*/order/',
					'Disallow: /api/',
					'Disallow: /*?next=',
					'Disallow: /',
					'',
					`Sitemap: ${SITE}/sitemap.xml`,
					''
				].join('\n');
	return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
