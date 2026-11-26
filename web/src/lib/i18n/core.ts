/**
 * Translations. Keys are the English text itself, so untranslated strings
 * simply show in English. `{0}`, `{1}` mark values filled in at runtime.
 *
 * The catalogs (es.json, zh.json) are shared with the iOS and Android apps:
 * `npm run i18n` copies them over (scripts/i18n.ts).
 */
import es from './es.json' with { type: 'json' };
import zh from './zh.json' with { type: 'json' };

export type Locale = 'en' | 'es' | 'zh';
export const LOCALES: { id: Locale; label: string }[] = [
	{ id: 'en', label: 'English' },
	{ id: 'es', label: 'Español' },
	{ id: 'zh', label: '中文' }
];
const CATALOGS: Record<Locale, Record<string, string>> = { en: {}, es, zh };

/** The best match for an Accept-Language header or a device language. */
export function pickLocale(header: string | null | undefined): Locale {
	for (const part of (header ?? '').split(',')) {
		const tag = part.split(';')[0].trim().toLowerCase();
		if (tag.startsWith('es')) return 'es';
		if (tag.startsWith('zh')) return 'zh';
		if (tag.startsWith('en')) return 'en';
	}
	return 'en';
}

export const isLocale = (v: unknown): v is Locale => v === 'en' || v === 'es' || v === 'zh';

/** Translate for a given locale. */
export function translate(locale: Locale, key: string, args: unknown[] = []) {
	const s = CATALOGS[locale][key] ?? key;
	return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)] ?? '') : m)) : s;
}

export const dateLocaleFor = (l: Locale) => ({ en: 'en-US', es: 'es-MX', zh: 'zh-CN' })[l];
