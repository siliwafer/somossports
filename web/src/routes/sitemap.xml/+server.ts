import { SITE, SEO_LOCALES, HREFLANG, localizedUrl } from '#lib/seo.ts';
import { publicSitemap } from '#lib/server/publicpages.ts';
import type { RequestHandler } from './$types';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Every indexable page, with its address in each language. */
export const GET: RequestHandler = async () => {
	const { leagues, tickets } = await publicSitemap();
	const pages: { path: string; lastmod?: string | null; priority: string; changefreq: string }[] = [
		{ path: '/', priority: '1.0', changefreq: 'weekly' },
		{ path: '/signup', priority: '0.6', changefreq: 'monthly' },
		{ path: '/login', priority: '0.3', changefreq: 'yearly' },
		...leagues.map((l) => ({ path: `/l/${l.slug}`, lastmod: l.lastmod, priority: '0.8', changefreq: 'daily' })),
		...tickets.map((t) => ({ path: `/t/${t.code}`, lastmod: t.lastmod, priority: '0.7', changefreq: 'daily' }))
	];
	const alternates = (path: string) =>
		[...SEO_LOCALES.map((l) => [HREFLANG[l], localizedUrl(path, l)]), ['x-default', localizedUrl(path, null)]]
			.map(([lang, href]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${esc(href)}"/>`)
			.join('');
	// Each language address is listed too, so all three get crawled.
	const urls = pages.flatMap((p) =>
		[null, ...SEO_LOCALES].map(
			(l) =>
				`<url><loc>${esc(localizedUrl(p.path, l))}</loc>${p.lastmod ? `<lastmod>${esc(p.lastmod.slice(0, 10))}</lastmod>` : ''}<changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority>${alternates(p.path)}</url>`
		)
	);
	const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
	return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
