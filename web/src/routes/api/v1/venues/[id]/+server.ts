import { api } from '#lib/server/api.ts';
import { deleteVenue, updateVenue, venueDetail } from '#lib/server/venues.ts';

/** A venue with its seating chart: sections and seats. */
export const GET = api(({ user, params }) => venueDetail(user, params.id!));
/** Body: { name?, address? }. */
export const PATCH = api(({ user, params, body }) => updateVenue(user, params.id!, body));
export const DELETE = api(({ user, params }) => deleteVenue(user, params.id!));
