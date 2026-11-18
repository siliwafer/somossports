import { api } from '#lib/server/api.ts';
import { createDirect } from '#lib/server/chat.ts';

/** Body: { userIds: string[] }. Guardians of any minor are copied automatically. */
export const POST = api(({ user, body }) => createDirect(user, body.userIds ?? []));
