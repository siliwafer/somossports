import { api, origin } from '#lib/server/api.ts';
import { createShareLink, shareLinks } from '#lib/server/recruiting.ts';

/** Recruiting links for a player. POST { recipientName, recipientOrg, recipientEmail | scoutId, include, clipIds, note, sendEmail }. */
export const GET = api(({ user, params, url }) => shareLinks(user, params.id!, origin(url)));
export const POST = api(({ user, params, body, url }) => createShareLink(user, params.id!, body, origin(url)));
