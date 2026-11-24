import { api, origin } from '#lib/server/api.ts';
import { updateLink } from '#lib/server/links.ts';

/** Body: { guardianName?, guardianEmail? }. */
export const PATCH = api(({ user, params, body, url }) => updateLink(user, params.id!, body, origin(url)));
