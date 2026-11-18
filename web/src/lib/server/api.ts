import { json, type RequestEvent, type RequestHandler } from '@sveltejs/kit';
import { ApiError, unauthorized } from './errors.ts';
import type { SessionUser } from './auth.ts';

type Ctx = RequestEvent & { user: SessionUser; body: Record<string, any> };

/**
 * Wraps an API route: requires a signed-in user (unless `public`), parses
 * the JSON body, and turns ApiErrors into `{ error: { code, message } }`.
 */
export function api(fn: (ctx: Ctx) => unknown, opts: { public?: boolean } = {}): RequestHandler {
	return async (event) => {
		try {
			if (!opts.public && !event.locals.user) throw unauthorized();
			let body: Record<string, any> = {};
			if (!['GET', 'HEAD', 'DELETE'].includes(event.request.method)) {
				const text = await event.request.text();
				if (text) {
					try {
						body = JSON.parse(text);
					} catch {
						throw new ApiError(400, 'bad_json', 'Request body must be JSON');
					}
				}
			}
			const result = await fn({ ...event, user: event.locals.user!, body } as Ctx);
			if (result instanceof Response) return result;
			if (result === undefined) return new Response(null, { status: 204 });
			return json(result);
		} catch (err) {
			if (err instanceof ApiError) {
				return json({ error: { code: err.code, message: err.message } }, { status: err.status });
			}
			console.error(err);
			return json({ error: { code: 'server_error', message: 'Something went wrong' } }, { status: 500 });
		}
	};
}

/** Public origin for links (calendar feeds). Set PUBLIC_BASE_URL behind a proxy. */
export function origin(url: URL) {
	return process.env.PUBLIC_BASE_URL?.replace(/\/$/, '') ?? url.origin;
}
