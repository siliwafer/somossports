import { api } from '#lib/server/api.ts';
import { placeRef } from '#lib/server/refs.ts';

/** Body: { matchId | eventId, refUserId, role?, mode: assign | request, note? }. */
export const POST = api(({ user, body }) => placeRef(user, body));
