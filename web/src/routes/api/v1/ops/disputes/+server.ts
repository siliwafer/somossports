import { api } from '#lib/server/api.ts';
import { listDisputes } from '#lib/server/disputes.ts';

/** Staff (finance): card disputes still open (?all=1 for every one). */
export const GET = api(({ user, url }) => listDisputes(user, url.searchParams.get('all') ? 'all' : 'open'));
