import { api } from '#lib/server/api.ts';
import { addScout, eventScouts } from '#lib/server/trips.ts';

export const GET = api(({ user, params }) => eventScouts(user, params.id!));
/** Staff: { name, organization, title, email, notes }. */
export const POST = api(({ user, params, body }) => addScout(user, params.id!, body));
