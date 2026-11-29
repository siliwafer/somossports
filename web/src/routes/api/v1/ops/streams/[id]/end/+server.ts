import { api } from '#lib/server/api.ts';
import { terminateStream } from '#lib/server/streams.ts';

/** Staff (moderators): end a live stream. Body: { reason, discard?: true to throw the recording away } */
export const POST = api(async ({ user, params, body }) => {
	await terminateStream(user, params.id!, body);
});
