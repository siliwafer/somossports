import { api } from '#lib/server/api.ts';
import { pastGames } from '#lib/server/scores.ts';

/** The team's past games, newest first, with scores and whether there's video. */
export const GET = api(({ user, params }) => pastGames(user, params.id!));
