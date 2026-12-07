/**
 * Search engines and link previews: the canonical site, per-language addresses
 * and structured data. Used by the Seo component and the robots, sitemap and
 * llms routes.
 *
 * Pages pick their language from the visitor (account, cookie, browser), so the
 * same address can show three languages. For search engines each language also
 * has its own address, `?lang=es`, and the plain address is the `x-default`.
 */
import type { Locale } from './i18n/core.ts';

/** The one address search engines should index. Every other host is kept out (see hooks.server.ts). */
export const SITE = 'https://somossports.com';
export const SITE_HOST = new URL(SITE).host;
export const SITE_NAME = 'Somos Sports';
export const OG_IMAGE = { url: `${SITE}/brand/og-image.png`, width: 1200, height: 630, alt: 'Somos Sports' };
export const LOGO = `${SITE}/brand/android-chrome-512.png`;

export const SEO_LOCALES: Locale[] = ['en', 'es', 'zh'];
export const HREFLANG: Record<Locale, string> = { en: 'en', es: 'es', zh: 'zh-Hans' };
export const OG_LOCALE: Record<Locale, string> = { en: 'en_US', es: 'es_MX', zh: 'zh_CN' };

/** The address of `path` in one language, or the language-picking default when `locale` is null. */
export const localizedUrl = (path: string, locale: Locale | null) => `${SITE}${path}${locale ? `?lang=${locale}` : ''}`;

/**
 * Pages search engines may index. The privacy policy and terms join once they're
 * final: they're still drafts with placeholders. Everything else (the signed-in app, email
 * links, the API) is sent with `X-Robots-Tag: noindex`.
 */
export function indexable(path: string) {
	return (
		path === '/' ||
		path === '/signup' ||
		path === '/login' ||
		/^\/l\/[\w-]+$/.test(path) ||
		/^\/t\/[\w-]+$/.test(path)
	);
}

/** A JSON-LD block, safe to put in the page head even when names come from users. */
export const jsonLd = (data: unknown) =>
	`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}</script>`;

/** Trim to what search results show, ending on a word. */
export function clip(text: string, max = 158) {
	const t = text.replace(/\s+/g, ' ').trim();
	if (t.length <= max) return t;
	const cut = t.slice(0, max - 1);
	return `${cut.slice(0, cut.lastIndexOf(' ') > max * 0.6 ? cut.lastIndexOf(' ') : cut.length).replace(/[\s,;:·–-]+$/, '')}…`;
}
