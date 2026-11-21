import { api } from '#lib/server/api.ts';
import { teamStats } from '#lib/server/scores.ts';

/** Season record and each player's totals. */
export const GET = api(({ user, params }) => teamStats(user, params.id!));
