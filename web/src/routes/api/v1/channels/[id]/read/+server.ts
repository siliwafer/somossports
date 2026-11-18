import { api } from '#lib/server/api.ts';
import { markRead } from '#lib/server/chat.ts';

export const POST = api(({ user, params, body }) => markRead(user, params.id!, Math.max(0, Number(body.seq) || 0)));
