import { api } from '#lib/server/api.ts';
import { createVenue, listVenues } from '#lib/server/venues.ts';

/** The organization's venues (any staff). */
export const GET = api(({ user, params }) => listVenues(user, params.id!));
/** Body: { name, address? }. Admins and ticketing staff. */
export const POST = api(({ user, params, body }) => createVenue(user, params.id!, body));
