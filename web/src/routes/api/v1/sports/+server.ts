import { api } from '#lib/server/api.ts';
import { SPORTS, LEVELS, GENDERS } from '#lib/sports.ts';

/** The sport catalogue and Discover filters, so clients can stay in step with the server. */
export const GET = api(() => ({ sports: SPORTS, levels: LEVELS, genders: GENDERS }), { public: true });
