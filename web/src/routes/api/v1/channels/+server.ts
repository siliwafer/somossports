import { api } from '#lib/server/api.ts';
import { listChannels } from '#lib/server/chat.ts';

export const GET = api(({ user }) => listChannels(user));
