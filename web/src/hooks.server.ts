import { sendRsvpReminders } from '#lib/server/events.ts';
import { sendNeedsReminders } from '#lib/server/needsreminders.ts';
import { sweepTimestamps } from '#lib/server/seal.ts';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { SESSION_COOKIE, userForToken, purgeExpired, loadUser } from '#lib/server/auth.ts';
import { json } from '@sveltejs/kit';
import { auditable, auditRequest, summarize } from '#lib/server/audit.ts';
import { isOps } from '#lib/server/staff.ts';
import { VIEW_AS_COOKIE } from '#lib/server/ops.ts';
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
	setInterval(() => void sendNeedsReminders().catch((err) => console.error('[needs]', err)), 3600_000).unref();
	setInterval(() => void sweepTimestamps().catch((err) => console.error('[tsa]', err)), 3600_000).unref();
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

	// Staff viewing the app as someone (web only, read-only): every page and read is theirs, nothing can change.
	const viewAs = event.locals.user && !header ? event.cookies.get(VIEW_AS_COOKIE) : undefined;
	if (viewAs && isOps(event.locals.user)) {
		const target = await loadUser(viewAs);
		if (target && target.id !== event.locals.user!.id) {
			event.locals.staffUser = event.locals.user;
			event.locals.user = target;
		}
	}
	const method = event.request.method;
	const path = event.url.pathname;
	if (event.locals.staffUser && !['GET', 'HEAD', 'OPTIONS'].includes(method) && path !== '/api/v1/ops/view-as' && path !== '/api/v1/auth/logout')
		return json({ error: { code: 'view_only', message: `You're viewing as ${event.locals.user!.name}: nothing can be changed. Stop viewing from the banner to act as yourself.` } }, { status: 403 });

	// The audit log: what was sent (summarized, before the route reads it).
	const logIt = !event.locals.staffUser && auditable(method, path);
	let summary: Record<string, unknown> | null = null;
	if (logIt && (event.request.headers.get('content-type') ?? '').includes('json') && Number(event.request.headers.get('content-length') ?? 0) < 64 * 1024) {
		try {
			const text = await event.request.clone().text();
			summary = text ? summarize(JSON.parse(text)) : null;
		} catch {
			summary = null;
		}
	}

	// Language: what they chose, else this browser's or device's.
	const device = pickLocale(event.request.headers.get('accept-language'));
	const cookie = event.cookies.get('tl.locale');
	const u = event.locals.user;
	// The apps show their own language (the device's), so their requests use it too.
	const app = ['ios', 'android'].includes(event.request.headers.get('x-client') ?? '');
	event.locals.locale = app ? device : isLocale(u?.locale) ? u.locale : isLocale(cookie) ? cookie : device;
	if (u && !event.locals.staffUser) void noteDeviceLocale(u.id, u.deviceLocale, device).catch(() => {});

	const response = await withLocale(event.locals.locale, () =>
		resolve(event, { transformPageChunk: ({ html }) => html.replace('<html lang="en">', `<html lang="${event.locals.locale === 'zh' ? 'zh-Hans' : event.locals.locale}">`) })
	);
	if (logIt) void auditRequest(event, response.status, summary).catch((err) => console.error('[audit]', err));
	for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!response.headers.has(k)) response.headers.set(k, v);
	if (process.env.NODE_ENV === 'production') {
		response.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
	}
	// Signed-in pages and API answers are private.
	if (event.locals.user && !response.headers.has('cache-control')) response.headers.set('cache-control', 'private, no-store');
	return response;
};
