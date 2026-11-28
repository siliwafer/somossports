import { api, origin } from '#lib/server/api.ts';
import { submitImport } from '#lib/server/imports.ts';

/** Body: { note? }. Sends everything not yet applied to Somos Sports staff. */
export const POST = api(({ user, params, body, url }) => submitImport(user, params.id, body, origin(url)));
