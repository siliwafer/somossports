import { api } from '#lib/server/api.ts';
import { registerTeam } from '#lib/server/orgs.ts';

/** Body: { teamId }. A coach registers their team; the organization accepts it. */
export const POST = api(({ user, params, body }) => registerTeam(user, params.id!, body.teamId));
