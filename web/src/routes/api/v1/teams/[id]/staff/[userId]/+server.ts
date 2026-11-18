import { api } from '#lib/server/api.ts';
import { removeStaff } from '#lib/server/teams.ts';

export const DELETE = api(({ user, params }) => removeStaff(user, params.id!, params.userId!));
