import { api } from '#lib/server/api.ts';
import { recordScore } from '#lib/server/orgs.ts';

/** Body: { homeScore, awayScore }. Winners advance in a bracket. */
export const POST = api(({ user, params, body }) => recordScore(user, params.id!, body));
