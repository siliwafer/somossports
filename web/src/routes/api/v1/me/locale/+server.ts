import { api } from '#lib/server/api.ts';
import { setLocale } from '#lib/server/locale.ts';

/** { locale: 'en' | 'es' | 'zh' | null } — null follows the device or browser. */
export const PUT = api(async ({ user, body, cookies }) => {
	const r = await setLocale(user.id, body.locale);
	if (r.locale) cookies.set('tl.locale', r.locale, { path: '/', maxAge: 365 * 86400, httpOnly: false, sameSite: 'lax' });
	else cookies.delete('tl.locale', { path: '/' });
	return r;
});
