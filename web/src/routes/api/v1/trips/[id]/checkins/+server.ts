import { api } from '#lib/server/api.ts';
import { checkIn } from '#lib/server/trips.ts';

/** Staff: { stage: departed | landed | hotel | home, playerIds? (default everyone traveling) } */
export const POST = api(({ user, params, body }) => checkIn(user, params.id!, body));
