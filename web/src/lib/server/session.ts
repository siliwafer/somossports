import type { Cookies } from '@sveltejs/kit';

type CookieOpts = Parameters<Cookies['set']>[2];

/** The web session cookie: httpOnly, SameSite=Lax, Secure except on plain-http localhost. */
export function sessionCookie(url: URL): CookieOpts {
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:' || process.env.NODE_ENV === 'production',
		maxAge: 60 * 86400
	};
}

/** Which client is calling: native apps send x-client: ios | android. */
export function clientKind(request: Request): 'web' | 'ios' | 'android' {
	const c = request.headers.get('x-client');
	return c === 'ios' || c === 'android' ? c : 'web';
}
