import { api } from '#lib/server/api.ts';
import { createLeague } from '#lib/server/orgs.ts';

/** Body: { name, sport, season }. */
export const POST = api(({ user, params, body }) => createLeague(user, params.id!, body));
