import { api } from '#lib/server/api.ts';
import { search } from '#lib/server/ops.ts';

/** Staff: find accounts, players, teams, organizations, orders, payments and disputes. ?q= */
export const GET = api(({ user, url }) => search(user, url.searchParams.get('q')));
