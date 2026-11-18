import { api } from '#lib/server/api.ts';
import { getHousehold } from '#lib/server/households.ts';

export const GET = api(({ user }) => getHousehold(user));
