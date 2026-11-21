import { api } from '#lib/server/api.ts';
import { requestToJoin, withdrawRequest } from '#lib/server/discover.ts';

/** Body: { playerIds, message? }. Ask to join a listed team. */
export const POST = api(({ user, params, body }) => requestToJoin(user, params.id!, body));
/** Query: ?playerId=. Take back a pending request. */
export const DELETE = api(({ user, params, url }) => withdrawRequest(user, params.id!, url.searchParams.get('playerId') ?? ''));
