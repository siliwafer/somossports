import { api } from '#lib/server/api.ts';
import { availableSubs } from '#lib/server/roles.ts';

/** Coach: players who said they're available to sub in this sport. */
export const GET = api(({ user, params }) => availableSubs(user, params.id!));
