/** The app's current language, for components. See core.ts. */
import { translate, dateLocaleFor, type Locale } from './core.ts';
export { LOCALES, pickLocale, isLocale, translate, type Locale } from './core.ts';

export const i18n = $state({ locale: 'en' as Locale });

/** Translate into the current locale. In components: {tr('Save')} or {tr('Opened {0} times', [n])}. */
export function tr(key: string, args: unknown[] = []) {
	return translate(i18n.locale, key, args);
}

/** For toLocaleDateString and Intl: dates in the app's language. */
export const dateLocale = () => dateLocaleFor(i18n.locale);
