import { api } from '#lib/client/api.ts';
import type { OrgDetail, RefProfile, TeamSummary } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const [org, teams] = await Promise.all([api.get<OrgDetail>(`/orgs/${params.id}`, fetch), api.get<TeamSummary[]>('/teams', fetch)]);
	const refs = org.canManage || org.roles.includes('ref_coordinator') ? await api.get<RefProfile[]>('/refs', fetch) : [];
	return { org, myTeams: teams.filter((t) => t.access === 'staff'), refs };
};
