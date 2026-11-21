import { api } from '#lib/server/api.ts';
import { divisionsForTeam } from '#lib/server/orgs.ts';

/** Divisions this team could enter or has entered (coaches only). */
export const GET = api(({ user, params }) => divisionsForTeam(user, params.id!));
