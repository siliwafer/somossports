import { api } from '#lib/server/api.ts';
import { setSeats } from '#lib/server/venues.ts';

/** PUT { seats: [{ row, seat, x, y, accessible? }] } replaces the section's seats (matched by row and seat). Returns the venue. */
export const PUT = api(({ user, params, body }) => setSeats(user, params.id!, body.seats), { maxBody: 1024 * 1024 });
