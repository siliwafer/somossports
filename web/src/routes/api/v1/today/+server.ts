import { api } from '#lib/server/api.ts';
import { today } from '#lib/server/today.ts';

/** Query: from, to (the client's local day as ISO times). */
export const GET = api(({ user, url }) => today(user, { from: url.searchParams.get('from'), to: url.searchParams.get('to') }));
