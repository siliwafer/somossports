import { api } from '#lib/server/api.ts';
import { discoverTeams } from '#lib/server/discover.ts';

/** Listed teams. Query: q, sport, level (rec|club|school|adult), gender (girls|boys). */
export const GET = api(({ user, url }) =>
	discoverTeams(user, {
		q: url.searchParams.get('q'),
		sport: url.searchParams.get('sport'),
		level: url.searchParams.get('level'),
		gender: url.searchParams.get('gender')
	})
);
