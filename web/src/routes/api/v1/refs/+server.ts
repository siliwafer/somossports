import { api } from '#lib/server/api.ts';
import { findRefs } from '#lib/server/refs.ts';

/** Available refs. Query: sport, q. */
export const GET = api(({ user, url }) => findRefs(user, { sport: url.searchParams.get('sport'), q: url.searchParams.get('q') }));
