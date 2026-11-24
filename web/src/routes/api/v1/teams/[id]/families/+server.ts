import { api, origin } from '#lib/server/api.ts';
import { listLinks } from '#lib/server/links.ts';

/** Imported families on this team and whether each has linked an account. Coaches only. */
export const GET = api(({ user, params, url }) => listLinks(user, params.id!, origin(url)));
