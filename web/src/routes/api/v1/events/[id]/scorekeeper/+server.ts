import { api } from '#lib/server/api.ts';
import { setScorekeeper } from '#lib/server/scores.ts';

/** Coach: hand the scorebook to a parent. Body: { userId } (null to take it back). */
export const PUT = api(({ user, params, body }) => setScorekeeper(user, params.id!, body.userId));
