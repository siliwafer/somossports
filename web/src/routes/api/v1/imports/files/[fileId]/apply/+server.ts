import { api, origin } from '#lib/server/api.ts';
import { applyFile } from '#lib/server/imports.ts';

/** Body: { teamId? | leagueId?, proposal? (latest edits), invite? (email families; default true) }. */
export const POST = api(({ user, params, body, url }) => applyFile(user, params.fileId, body, origin(url)), { maxBody: 2 * 1024 * 1024 });
