import { api } from '#lib/server/api.ts';
import { getChannel } from '#lib/server/chat.ts';

export const GET = api(({ user, params }) => getChannel(user, params.id!));
