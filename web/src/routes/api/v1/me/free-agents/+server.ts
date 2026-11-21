import { api } from '#lib/server/api.ts';
import { myFreeAgents } from '#lib/server/roles.ts';

/** League sign-ups for you and your players. */
export const GET = api(({ user }) => myFreeAgents(user));
