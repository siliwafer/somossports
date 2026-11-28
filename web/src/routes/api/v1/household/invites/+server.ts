import { api } from '#lib/server/api.ts';
import { cancelHouseholdInvites, createHouseholdInvite } from '#lib/server/households.ts';

export const POST = api(({ user }) => createHouseholdInvite(user));
/** Any co-guardian invite not used yet stops working. */
export const DELETE = api(({ user }) => cancelHouseholdInvites(user));
