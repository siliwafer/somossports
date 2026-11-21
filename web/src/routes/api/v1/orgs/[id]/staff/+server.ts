import { api } from '#lib/server/api.ts';
import { addOrgRole } from '#lib/server/orgs.ts';

/** Body: { email, role: admin | scheduler | ref_coordinator }. */
export const POST = api(({ user, params, body }) => addOrgRole(user, params.id!, body.email, body.role));
