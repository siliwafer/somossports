import { api } from '#lib/server/api.ts';
import { resolveReport } from '#lib/server/chat.ts';

/** Mark a report handled. */
export const DELETE = api(({ user, params }) => resolveReport(user, params.id!));
