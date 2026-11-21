import { api } from '#lib/server/api.ts';
import { scheduleDivision } from '#lib/server/orgs.ts';

/** Body: { firstGameAt, gameMinutes?, daysBetweenRounds?, locationName?, address? }. Makes the bracket or round robin. */
export const POST = api(({ user, params, body }) => scheduleDivision(user, params.id!, body));
