import { api } from '#lib/server/api.ts';
import { duplicateSection } from '#lib/server/venues.ts';

/** Copy a section (shape and seats), moved by { dx, dy } as fractions of the chart. */
export const POST = api(({ user, params, body }) => duplicateSection(user, params.id!, body));
