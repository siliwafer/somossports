import { api } from '#lib/server/api.ts';
import { cancelSubRequest, getSubRequest } from '#lib/server/subs.ts';

export const GET = api(({ user, params }) => getSubRequest(user, params.id!));
export const DELETE = api(({ user, params }) => cancelSubRequest(user, params.id!));
