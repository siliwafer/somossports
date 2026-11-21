import { api } from '#lib/client/api.ts';
import type { League, OrgSummary } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const [orgs, open] = await Promise.all([api.get<OrgSummary[]>('/orgs', fetch), api.get<League[]>('/leagues', fetch)]);
	return { orgs, open };
};
