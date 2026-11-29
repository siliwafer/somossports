import { api } from '#lib/server/api.ts';
import { copyLayout } from '#lib/server/venues.ts';

/** Copy another venue's chart into this empty one. Body: { fromVenueId } */
export const POST = api(({ user, params, body }) => copyLayout(user, params.id!, body.fromVenueId));
