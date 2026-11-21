import { api } from '#lib/server/api.ts';
import { openLeagues } from '#lib/server/orgs.ts';

/** Leagues taking registrations. Query: sport, q. */
export const GET = api(({ user, url }) => openLeagues(user, { sport: url.searchParams.get('sport'), q: url.searchParams.get('q') }));
