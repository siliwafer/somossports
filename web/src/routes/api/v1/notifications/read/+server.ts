import { api } from '#lib/server/api.ts';
import { run, now } from '#lib/server/db.ts';

/** Body: { ids?: string[] } — omit ids to mark everything read. */
export const POST = api(async ({ user, body }) => {
	const ids: string[] = Array.isArray(body.ids) ? body.ids.slice(0, 500) : [];
	if (ids.length) {
		for (const i of ids) await run('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?', now(), i, user.id);
	} else {
		await run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), user.id);
	}
});
