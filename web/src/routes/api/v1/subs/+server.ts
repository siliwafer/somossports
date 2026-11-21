import { api } from '#lib/server/api.ts';
import { openSubRequests } from '#lib/server/subs.ts';

/** Open sub requests. Query: days (default 7), sport. */
export const GET = api(({ user, url }) => openSubRequests(user, { days: Number(url.searchParams.get('days')) || 7, sport: url.searchParams.get('sport') }));
