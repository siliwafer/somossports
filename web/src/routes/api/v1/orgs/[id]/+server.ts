import { api } from '#lib/server/api.ts';
import { orgDetail } from '#lib/server/orgs.ts';

export const GET = api(({ user, params }) => orgDetail(user, params.id!));
