import { api } from '#lib/server/api.ts';
import { addClubRole } from '#lib/server/teams.ts';

export const POST = api(({ user, params, body }) => addClubRole(user, params.id!, String(body.email ?? ''), body.role));
