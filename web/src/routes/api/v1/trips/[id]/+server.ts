import { api } from '#lib/server/api.ts';
import { deleteTrip, getTrip, updateTrip } from '#lib/server/trips.ts';

export const GET = api(({ user, params }) => getTrip(user, params.id!));
/** Same body as creating; anything left out stays. notify: true tells the team it changed. */
export const PATCH = api(({ user, params, body }) => updateTrip(user, params.id!, body));
export const DELETE = api(({ user, params }) => deleteTrip(user, params.id!));
