import { api } from '#lib/server/api.ts';
import { decideRequest } from '#lib/server/discover.ts';

/** Body: { action: 'accept' | 'decline' }. Returns the remaining open requests. */
export const POST = api(({ user, params, body }) => decideRequest(user, params.id!, params.requestId!, body.action));
