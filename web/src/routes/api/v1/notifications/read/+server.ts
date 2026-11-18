import { api } from '#lib/server/api.ts';
import { run, now } from '#lib/server/db.ts';

/** Body: { ids?: string[] } — omit ids to mark everything read. */
export const POST = api(({ user, body }) => {
	const ids: string[] = body.ids ?? [];
	if (ids.length) {
		for (const i of ids) run('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?', now(), i, user.id);
	} else {
		run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), user.id);
	}
});
