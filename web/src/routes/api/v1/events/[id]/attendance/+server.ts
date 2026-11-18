import { api } from '#lib/server/api.ts';
import { setAttendance } from '#lib/server/events.ts';

/** Body: { marks: [{ playerId, present }] } */
export const PUT = api(({ user, params, body }) => setAttendance(user, params.id!, body.marks ?? []));
