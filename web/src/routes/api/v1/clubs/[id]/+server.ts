import { api } from '#lib/server/api.ts';
import { clubOverview } from '#lib/server/teams.ts';

export const GET = api(({ user, params }) => clubOverview(user, params.id!));
