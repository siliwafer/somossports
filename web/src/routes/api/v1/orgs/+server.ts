import { api } from '#lib/server/api.ts';
import { createOrg, myOrgs } from '#lib/server/orgs.ts';

export const GET = api(({ user }) => myOrgs(user));
/** Body: { name, kind?, city?, about? }. You become its admin. */
export const POST = api(({ user, body }) => createOrg(user, body));
