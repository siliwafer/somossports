import { api } from '#lib/server/api.ts';
import { opsSetStatus } from '#lib/server/imports.ts';

/** Body: { status: open | submitted | in_progress | done, message? }. */
export const POST = api(({ user, params, body }) => opsSetStatus(user, params.id, body));
