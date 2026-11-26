import { api } from '#lib/server/api.ts';
import { createSection } from '#lib/server/venues.ts';

/** Body: { name, kind: reserved | ga, color?, points: [[x, y], ...], capacity? (ga) }. Returns the venue. */
export const POST = api(({ user, params, body }) => createSection(user, params.id!, body));
