import { api } from '#lib/server/api.ts';
import { league, updateLeague } from '#lib/server/orgs.ts';

export const GET = api(({ user, params }) => league(user, params.id!));
/** Body: { registrationOpen?, name? }. */
export const PATCH = api(({ user, params, body }) => updateLeague(user, params.id!, body));
