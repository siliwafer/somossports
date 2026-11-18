import { api } from '#lib/server/api.ts';
import { getChannel, markRead } from '#lib/server/chat.ts';

export const POST = api(({ user, params, body }) => {
	getChannel(user, params.id!);
	markRead(user, params.id!, Number(body.seq) || 0);
});
