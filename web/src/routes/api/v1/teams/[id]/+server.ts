import { api } from '#lib/server/api.ts';
import { getTeam, updateTeam } from '#lib/server/teams.ts';

export const GET = api(({ user, params }) => getTeam(user, params.id!));
export const PATCH = api(({ user, params, body }) => updateTeam(user, params.id!, body));
