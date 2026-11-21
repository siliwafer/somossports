import { api } from '#lib/server/api.ts';
import { decideRegistration, withdrawTeam } from '#lib/server/orgs.ts';

/** Body: { action: accept | decline } (organization staff). */
export const POST = api(({ user, params, body }) => decideRegistration(user, params.id!, params.teamId!, body.action));
export const DELETE = api(({ user, params }) => withdrawTeam(user, params.id!, params.teamId!));
