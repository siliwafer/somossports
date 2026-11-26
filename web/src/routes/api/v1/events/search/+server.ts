import { api } from '#lib/server/api.ts';
import { searchEvents } from '#lib/server/events.ts';

/** GET /api/v1/events/search?q=… : the family and coaching schedule matching every word, upcoming then past. */
export const GET = api(({ user, url }) => searchEvents(user, url.searchParams.get('q')));
