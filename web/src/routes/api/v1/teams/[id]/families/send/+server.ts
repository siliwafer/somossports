import { api, origin } from '#lib/server/api.ts';
import { sendAllLinks } from '#lib/server/links.ts';

/** Email every family that has an address and hasn't been invited yet. */
export const POST = api(({ user, params, url }) => sendAllLinks(user, params.id!, origin(url)));
