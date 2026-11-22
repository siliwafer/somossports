import { json, type RequestEvent, type RequestHandler } from '@sveltejs/kit';
import { ApiError, unauthorized } from './errors.ts';
import { limit, LIMITS } from './ratelimit.ts';
import type { SessionUser } from './auth.ts';
import { t } from './locale.ts';

type Ctx = RequestEvent & { user: SessionUser; body: Record<string, any> };

const MAX_BODY = 64 * 1024;

/**
 * Wraps an API route: requires a signed-in user (unless `public`), parses
 * the JSON body, applies a per-user write limit, and turns ApiErrors into
 * `{ error: { code, message } }`.
 */
export function api(fn: (ctx: Ctx) => unknown, opts: { public?: boolean; maxBody?: number } = {}): RequestHandler {
	return async (event) => {
		try {
			if (!opts.public && !event.locals.user) throw unauthorized();
			let body: Record<string, any> = {};
			if (!['GET', 'HEAD', 'DELETE'].includes(event.request.method)) {
				if (event.locals.user) await limit(`write:${event.locals.user.id}`, LIMITS.writesPerUser);
				const text = await event.request.text();
				if (text.length > (opts.maxBody ?? MAX_BODY)) throw new ApiError(413, 'too_large', 'Request body is too large');
				if (text) {
					try {
						body = JSON.parse(text);
					} catch {
						throw new ApiError(400, 'bad_json', 'Request body must be JSON');
					}
					if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiError(400, 'bad_json', 'Request body must be a JSON object');
				}
			}
			const result = await fn({ ...event, user: event.locals.user!, body } as Ctx);
			if (result instanceof Response) return result;
			if (result === undefined) return new Response(null, { status: 204 });
			return json(result);
		} catch (err) {
			if (err instanceof ApiError) {
				const headers: Record<string, string> = err.retryAfter ? { 'retry-after': String(err.retryAfter) } : {};
				return json({ error: { code: err.code, message: t(err.message) } }, { status: err.status, headers });
			}
			// Unique constraint raced by a concurrent request (e.g. two sign-ups with one email).
			if ((err as { code?: string })?.code === '23505') {
				return json({ error: { code: 'conflict', message: t('That already exists') } }, { status: 409 });
			}
			console.error(err);
			return json({ error: { code: 'server_error', message: t('Something went wrong') } }, { status: 500 });
		}
	};
}

/** Public origin for links (calendar feeds, emails). Set PUBLIC_BASE_URL in production. */
export function origin(url: URL) {
	return process.env.PUBLIC_BASE_URL?.replace(/\/$/, '') ?? url.origin;
}

/** The caller's IP. Behind Railway's proxy, set ADDRESS_HEADER=X-Forwarded-For and XFF_DEPTH=1. */
export function clientIp(event: RequestEvent) {
	try {
		return event.getClientAddress();
	} catch {
		return 'unknown';
	}
}
