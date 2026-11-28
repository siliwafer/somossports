import { api } from '#lib/server/api.ts';
import { addClubRole, removeClubRole } from '#lib/server/teams.ts';

export const POST = api(({ user, params, body }) => addClubRole(user, params.id!, String(body.email ?? ''), body.role));
/** Query: ?userId=&role= */
export const DELETE = api(({ user, params, url }) => removeClubRole(user, params.id!, url.searchParams.get('userId') ?? '', url.searchParams.get('role')));
