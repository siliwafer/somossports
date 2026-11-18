import { api } from '#lib/server/api.ts';
import { createHouseholdInvite } from '#lib/server/households.ts';

export const POST = api(({ user }) => createHouseholdInvite(user));
