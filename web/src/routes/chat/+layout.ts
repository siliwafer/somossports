import { api } from '#lib/client/api.ts';
import type { Channel, Household, TeamSummary } from '#lib/types.ts';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ fetch, depends, parent }) => {
	depends('app:channels');
	const { user } = await parent();
	// Teams and kids only label the rooms (whose team is whose), so the list still loads without them.
	const [channels, teams, household] = await Promise.all([
		api.get<Channel[]>('/channels', fetch),
		api.get<TeamSummary[]>('/teams', fetch).catch(() => [] as TeamSummary[]),
		user?.householdId ? api.get<Household>('/household', fetch).catch(() => null) : Promise.resolve(null)
	]);
	return { channels, teams, household };
};
