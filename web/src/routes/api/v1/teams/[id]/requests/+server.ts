import { api } from '#lib/server/api.ts';
import { listRequests } from '#lib/server/discover.ts';

export const GET = api(({ user, params }) => listRequests(user, params.id!));
