import { api } from '#lib/server/api.ts';
import { addTyped } from '#lib/server/imports.ts';

/** Body: { kind: roster | schedule | form }: an empty one to type or paste in. */
export const POST = api(({ user, params, body }) => addTyped(user, params.id, body.kind));
