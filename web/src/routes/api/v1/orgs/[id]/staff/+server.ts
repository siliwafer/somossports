import { api } from '#lib/server/api.ts';
import { addOrgRole, removeOrgRole } from '#lib/server/orgs.ts';

/** Body: { email, role: admin | scheduler | ref_coordinator | ticketing | scanner }. */
export const POST = api(({ user, params, body }) => addOrgRole(user, params.id!, body.email, body.role));
/** ?userId=&role= takes that role away. The last admin stays. */
export const DELETE = api(({ user, params, url }) => removeOrgRole(user, params.id!, url.searchParams.get('userId') ?? '', url.searchParams.get('role')));
