import { api } from '#lib/server/api.ts';
import { myRefGames, refProfile, saveRefProfile } from '#lib/server/refs.ts';

/** Your ref profile and upcoming games. */
export const GET = api(async ({ user }) => ({ profile: await refProfile(user.id), games: await myRefGames(user) }));
/** Body: { enabled?, sports?, city?, bio?, available? }. */
export const PUT = api(async ({ user, body }) => ({ profile: await saveRefProfile(user, body), games: await myRefGames(user) }));
