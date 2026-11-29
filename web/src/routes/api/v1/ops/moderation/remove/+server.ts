import { api } from '#lib/server/api.ts';
import { removeContent } from '#lib/server/moderation.ts';

/** Staff (moderators): take down a message, post or clip. Body: { kind, id, reportId? } */
export const POST = api(async ({ user, body }) => {
	await removeContent(user, body);
});
