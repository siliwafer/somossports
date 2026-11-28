import { api } from '#lib/server/api.ts';
import { leaveHousehold } from '#lib/server/households.ts';

/** Leave this family; another guardian stays with the kids. */
export const POST = api(({ user }) => leaveHousehold(user));
