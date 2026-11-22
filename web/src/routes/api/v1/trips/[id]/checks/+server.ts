import { api } from '#lib/server/api.ts';
import { setCheck } from '#lib/server/trips.ts';

/** { itemId, playerId, checked } */
export const POST = api(({ user, params, body }) => setCheck(user, params.id!, body));
