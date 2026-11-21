import { api } from '#lib/server/api.ts';
import { inviteSub } from '#lib/server/roles.ts';

/** Coach: ask an available player to offer on this sub request. Body: { userId }. */
export const POST = api(({ user, params, body }) => inviteSub(user, params.id!, body.userId));
