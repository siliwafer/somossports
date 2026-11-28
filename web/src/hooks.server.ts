import { sendRsvpReminders } from '#lib/server/events.ts';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { SESSION_COOKIE, userForToken, purgeExpired } from '#lib/server/auth.ts';
import { startPushWorker } from '#lib/server/push.ts';
import { dbKind } from '#lib/server/db.ts';
import { processStreams } from '#lib/server/streams.ts';
import { sendPaymentReminders, syncAllOrgPlayerFees } from '#lib/server/payments.ts';
import { sweepPayouts } from '#lib/server/payouts.ts';
import { withLocale, noteDeviceLocale } from '#lib/server/locale.ts';
import { pickLocale, isLocale } from '#lib/i18n/core.ts';

export const init: ServerInit = async () => {
	// Connects and applies any pending migrations before the first request.
	console.info(`[db] ready (${await dbKind()})`);
	startPushWorker();
	setInterval(() => void purgeExpired().catch((err) => console.error('[purge]', err)), 3600_000).unref();
	// Game video: end abandoned streams, archive recordings, cut clips.
	setInterval(() => void processStreams().catch((err) => console.error('[video]', err)), 10_000).unref();
	// Payment reminders: each due line at most every 3 days.
	setInterval(() => void sendPaymentReminders().catch((err) => console.error('[payments]', err)), 3600_000).unref();
	setInterval(() => void sendRsvpReminders().catch((err) => console.error('[rsvp]', err)), 3600_000).unref();
	// Organization player registration: new players, and registrations that have lapsed.
	setInterval(() => void syncAllOrgPlayerFees().catch((err) => console.error('[payments]', err)), 3600_000).unref();
	// Payouts: send what teams and organizations are owed once they can take it; retry failures.
	setInterval(() => void sweepPayouts().catch((err) => console.error('[payouts]', err)), 3600_000).unref();
};

const SECURITY_HEADERS: Record<string, string> = {
	'x-content-type-options': 'nosniff',
	'x-frame-options': 'DENY',
	'referrer-policy': 'strict-origin-when-cross-origin',
	// Camera and microphone for going live from the browser; nothing for other sites.
	'permissions-policy': 'camera=(self), microphone=(self), geolocation=(), payment=()',
	'cross-origin-opener-policy': 'same-origin'
};

export const handle: Handle = async ({ event, resolve }) => {
	// Native apps send a bearer token; the web app uses an httpOnly cookie.
	const header = event.request.headers.get('authorization');
	const token = header?.startsWith('Bearer ') ? header.slice(7) : (event.cookies.get(SESSION_COOKIE) ?? null);
	event.locals.token = token;
	event.locals.user = token && token.length < 200 ? await userForToken(token) : null;

	// Language: what they chose, else this browser's or device's.
	const device = pickLocale(event.request.headers.get('accept-language'));
	const cookie = event.cookies.get('tl.locale');
	const u = event.locals.user;
	// The apps show their own language (the device's), so their requests use it too.
	const app = ['ios', 'android'].includes(event.request.headers.get('x-client') ?? '');
	event.locals.locale = app ? device : isLocale(u?.locale) ? u.locale : isLocale(cookie) ? cookie : device;
	if (u) void noteDeviceLocale(u.id, u.deviceLocale, device).catch(() => {});

	const response = await withLocale(event.locals.locale, () =>
		resolve(event, { transformPageChunk: ({ html }) => html.replace('<html lang="en">', `<html lang="${event.locals.locale === 'zh' ? 'zh-Hans' : event.locals.locale}">`) })
	);
	for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!response.headers.has(k)) response.headers.set(k, v);
	if (process.env.NODE_ENV === 'production') {
		response.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
	}
	// Signed-in pages and API answers are private.
	if (event.locals.user && !response.headers.has('cache-control')) response.headers.set('cache-control', 'private, no-store');
	return response;
};
