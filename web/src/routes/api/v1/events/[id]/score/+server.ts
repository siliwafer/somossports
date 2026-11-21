import { api } from '#lib/server/api.ts';
import { gameSheet, setScore } from '#lib/server/scores.ts';

/** The game's score, stats, recap and whether you can keep score. */
export const GET = api(({ user, params }) => gameSheet(user, params.id!));
/** Scorekeeper: { us?, them?, period?, status?: 'live'|'final' }. */
export const PUT = api(({ user, params, body }) => setScore(user, params.id!, body));
