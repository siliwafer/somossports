import { api } from '#lib/server/api.ts';
import { getImport, updateImport } from '#lib/server/imports.ts';

export const GET = api(({ user, params }) => getImport(user, params.id));
/** Body: { title?, note? }. */
export const PATCH = api(({ user, params, body }) => updateImport(user, params.id, body));
