import { api } from '#lib/server/api.ts';
import { setRsvp } from '#lib/server/events.ts';

export const PUT = api(({ user, params, body }) => setRsvp(user, params.id!, params.playerId!, body.status, body.note));
