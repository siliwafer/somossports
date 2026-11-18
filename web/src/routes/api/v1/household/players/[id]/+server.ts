import { api } from '#lib/server/api.ts';
import { removePlayer, updatePlayer } from '#lib/server/households.ts';

export const PATCH = api(({ user, body, params }) => updatePlayer(user, params.id!, body));
export const DELETE = api(({ user, params }) => removePlayer(user, params.id!));
