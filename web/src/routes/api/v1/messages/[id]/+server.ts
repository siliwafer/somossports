import { api } from '#lib/server/api.ts';
import { deleteMessage } from '#lib/server/chat.ts';

/** Remove your own message (not allowed where players under 18 are in the conversation). */
export const DELETE = api(({ user, params }) => deleteMessage(user, params.id!));
