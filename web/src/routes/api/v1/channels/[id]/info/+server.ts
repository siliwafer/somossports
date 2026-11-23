import { api, origin } from '#lib/server/api.ts';
import { channelInfo } from '#lib/server/chat.ts';

/** Photos, documents and links shared in a conversation, and who is in it. */
export const GET = api(({ user, params, url }) => channelInfo(user, params.id!, origin(url)));
