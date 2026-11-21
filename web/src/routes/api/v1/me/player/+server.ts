import { api } from '#lib/server/api.ts';
import { addSelfAsPlayer } from '#lib/server/roles.ts';

/** Adults who play: add yourself as a player. Body: { birthdate }. */
export const POST = api(({ user, body }) => addSelfAsPlayer(user, body));
