import { api } from '#lib/server/api.ts';
import { division } from '#lib/server/orgs.ts';

export const GET = api(({ user, params }) => division(user, params.id!));
