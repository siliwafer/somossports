import { api } from '#lib/server/api.ts';
import { opsPayouts } from '#lib/server/payouts.ts';

/** Staff: money still owed to teams and organizations, and transfers that failed. */
export const GET = api(({ user }) => opsPayouts(user));
