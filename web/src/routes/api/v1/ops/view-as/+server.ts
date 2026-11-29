import { api } from '#lib/server/api.ts';
import { startViewAs, stopViewAs } from '#lib/server/ops.ts';

/** Staff: see the web app as this person, read-only. Body: { userId } */
export const POST = api(({ user, body, cookies, url, locals }) => startViewAs(locals.staffUser ?? user, body.userId, cookies, url.protocol === 'https:'));

/** Back to yourself. */
export const DELETE = api(({ cookies }) => {
	stopViewAs(cookies);
});
