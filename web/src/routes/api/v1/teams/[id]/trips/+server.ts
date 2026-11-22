import { api } from '#lib/server/api.ts';
import { createTrip, teamTrips } from '#lib/server/trips.ts';

export const GET = api(({ user, params }) => teamTrips(user, params.id!));
/** Staff: { title, notes, hotel: { name, address, phone, checkIn, checkOut }, rooms, flights, chaperones, eventIds }. */
export const POST = api(({ user, params, body }) => createTrip(user, params.id!, body));
