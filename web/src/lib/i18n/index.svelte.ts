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

/** A value from the server (a role, a status, a gender) shown as a word: trv('accepted') → "Aceptado". */
export const trv = (v: string | null | undefined) => (v ? tr(v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, ' ')) : '');

/** "Rivera family" (how households are named) in the current language: "Familia Rivera". */
export const familyName = (name: string | null | undefined) => {
	if (!name) return '';
	const m = /^(.*) family$/i.exec(name);
	return m ? tr('{0} family', [m[1]]) : name;
};
