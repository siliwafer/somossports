import { api } from '#lib/client/api.ts';
import type { Team, TeamEvent } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const [team, events] = await Promise.all([
		api.get<Team>(`/teams/${params.id}`, fetch),
		api.get<TeamEvent[]>(`/events?scope=team&scopeId=${params.id}`, fetch)
	]);
	return { team, events };
};
