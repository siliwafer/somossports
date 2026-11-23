import { api } from '#lib/server/api.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import { listMessages, sendMessage, MESSAGE_MAX_BODY } from '#lib/server/chat.ts';

/** GET ?after=seq (poll for new) or ?before=seq (page back). */
export const GET = api(({ user, params, url }) =>
	listMessages(user, params.id!, {
		after: Number(url.searchParams.get('after')) || undefined,
		before: Number(url.searchParams.get('before')) || undefined,
		limit: Number(url.searchParams.get('limit')) || undefined
	})
);
/** Body: { body, attachments?: [{ name, data (base64) }] }. */
export const POST = api(
	async ({ user, params, body }) => {
		await limit(`msg:${user.id}`, LIMITS.messagesPerUser);
		return sendMessage(user, params.id!, String(body.body ?? ''), body.attachments);
	},
	{ maxBody: MESSAGE_MAX_BODY }
);
