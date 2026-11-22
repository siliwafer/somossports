import { api } from '#lib/server/api.ts';
import { removeScout } from '#lib/server/trips.ts';

export const DELETE = api(({ user, params }) => removeScout(user, params.id!));
