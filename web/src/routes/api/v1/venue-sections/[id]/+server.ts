import { api } from '#lib/server/api.ts';
import { deleteSection, updateSection } from '#lib/server/venues.ts';

/** Body: any of { name, kind, color, points, capacity }. Returns the venue. */
export const PATCH = api(({ user, params, body }) => updateSection(user, params.id!, body));
export const DELETE = api(({ user, params }) => deleteSection(user, params.id!));
