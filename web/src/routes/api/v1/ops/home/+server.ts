import { api } from '#lib/server/api.ts';
import { opsHome } from '#lib/server/ops.ts';

/** Staff: what's waiting (reports, imports, payouts, disputes, consent) and platform health. */
export const GET = api(({ user }) => opsHome(user));
