import { api } from '#lib/server/api.ts';
import { postMessage } from '#lib/server/imports.ts';

/** Body: { body }. */
export const POST = api(({ user, params, body }) => postMessage(user, params.id, body));
