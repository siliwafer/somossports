import { api } from '#lib/client/api.ts';
import type { JoinRequest, Team, TeamEvent } from '#lib/types.ts';

type TeamDivision = { divisionId: string; divisionName: string; leagueName: string; orgName: string; status: string | null };
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const [team, events] = await Promise.all([
		api.get<Team>(`/teams/${params.id}`, fetch),
		api.get<TeamEvent[]>(`/events?scope=team&scopeId=${params.id}`, fetch)
	]);
	const [requests, divisions] = await Promise.all([
		team.pendingRequests ? api.get<JoinRequest[]>(`/teams/${params.id}/requests`, fetch) : Promise.resolve([]),
		team.access === 'staff' ? api.get<TeamDivision[]>(`/teams/${params.id}/divisions`, fetch) : Promise.resolve([])
	]);
	return { team, events, requests, divisions };
};
