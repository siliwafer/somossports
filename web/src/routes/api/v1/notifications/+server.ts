import { api } from '#lib/server/api.ts';
import { all, get } from '#lib/server/db.ts';
import { noticeText } from '#lib/server/notify.ts';
import type { Notification } from '#lib/types.ts';

export const GET = api(async ({ user }) => {
	const items = (await all<{ id: string; kind: string; title: string; body: string; texts: string | null; event_id: string | null; path: string | null; read_at: string | null; created_at: string }>(
		'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100',
		user.id
	)).map<Notification>((n) => ({ id: n.id, kind: n.kind, ...noticeText(n), eventId: n.event_id, path: n.path, read: !!n.read_at, createdAt: n.created_at }));
	const unread = (await get<{ n: number }>('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', user.id))!.n;
	return { unread, items };
});
