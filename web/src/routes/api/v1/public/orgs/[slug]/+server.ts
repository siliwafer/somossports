import { api } from '#lib/server/api.ts';
import { publicOrg } from '#lib/server/publicpages.ts';

/** Anyone: an organization's published schedules, brackets and standings (team names only). */
export const GET = api(({ params }) => publicOrg(params.slug!), { public: true });
