import { api } from '#lib/server/api.ts';
import { getSubAvailability, setSubAvailability } from '#lib/server/roles.ts';

export const GET = api(({ user }) => getSubAvailability(user));
/** Body: { available, playerId?, sports[], positions?, city?, maxMiles? }. */
export const PUT = api(({ user, body }) => setSubAvailability(user, body));
