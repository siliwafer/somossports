import { api } from '#lib/server/api.ts';
import { deleteStat } from '#lib/server/scores.ts';

export const DELETE = api(({ user, params }) => deleteStat(user, params.id!));
