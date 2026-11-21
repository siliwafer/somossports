import { api } from '#lib/server/api.ts';
import { addStat } from '#lib/server/scores.ts';

/** Scorekeeper: { stat, playerId?, side?: 'us'|'them', period? }. Scoring stats add to the score. */
export const POST = api(({ user, params, body }) => addStat(user, params.id!, body));
