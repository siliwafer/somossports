import { api, origin } from '#lib/server/api.ts';
import { sendLink } from '#lib/server/links.ts';

/** Email this family their link (again). */
export const POST = api(({ user, params, url }) => sendLink(user, params.id!, origin(url)));
