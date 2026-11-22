/**
 * The language of the current request, for text the server writes: error
 * messages, event titles. Set in hooks.server.ts; read anywhere below it.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { get, run } from './db.ts';
import { translate, isLocale, type Locale } from '../i18n/core.ts';

const store = new AsyncLocalStorage<Locale>();

export const withLocale = <T>(locale: Locale, fn: () => T) => store.run(locale, fn);
export const requestLocale = (): Locale => store.getStore() ?? 'en';
/** Translate into the current request's language. */
export const t = (key: string, args: unknown[] = []) => translate(requestLocale(), key, args);

/** Someone's language for notifications and emails: their choice, else their device's. */
export async function localeOf(userId: string): Promise<Locale> {
	const u = await get<{ locale: string | null; device_locale: string | null }>('SELECT locale, device_locale FROM users WHERE id = ?', userId);
	return isLocale(u?.locale) ? u.locale : isLocale(u?.device_locale) ? u.device_locale : 'en';
}

/** Remember the device's language (so pushes arrive in it). Only writes when it changes. */
export async function noteDeviceLocale(userId: string, current: string | null | undefined, seen: Locale) {
	if (current !== seen) await run('UPDATE users SET device_locale = ? WHERE id = ?', seen, userId);
}

export async function setLocale(userId: string, locale: unknown) {
	const l = isLocale(locale) ? locale : null;
	await run('UPDATE users SET locale = ? WHERE id = ?', l, userId);
	return { locale: l };
}

/**
 * Text to translate later, for someone else: notifications are written in each
 * recipient's language, not the sender's. Renders as English by default.
 */
export class Msg {
	readonly key: string;
	readonly args: unknown[];
	constructor(key: string, args: unknown[] = []) {
		this.key = key;
		this.args = args;
	}
	in(locale: Locale): string {
		return translate(locale, this.key, this.args.map((a) => (a instanceof Msg ? a.in(locale) : typeof a === 'function' ? (a as (l: Locale) => string)(locale) : a)));
	}
	toString() {
		return this.in('en');
	}
}
export const tl = (key: string, args: unknown[] = []) => new Msg(key, args);
export const textIn = (v: string | Msg, locale: Locale) => (typeof v === 'string' ? v : v.in(locale));

/** A value worked out in each recipient's language, e.g. an event title or a date. */
export const inEach = (fn: (locale: Locale) => string) => fn;
/** Join pieces, each rendered in the recipient's language. */
export const joined = (parts: unknown[], sep = ' · ') => tl(parts.map((_, i) => `{${i}}`).join(sep), parts);
