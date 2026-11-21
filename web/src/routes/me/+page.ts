import { api } from '#lib/client/api.ts';
import type { Household, TeamSummary } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, parent }) => {
	const { user } = await parent();
	const [teams, household] = await Promise.all([
		api.get<TeamSummary[]>('/teams', fetch),
		user?.householdId ? api.get<Household>('/household', fetch) : Promise.resolve(null)
	]);
	return { teams, household };
};
