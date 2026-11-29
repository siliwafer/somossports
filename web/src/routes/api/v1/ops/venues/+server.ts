import { api } from '#lib/server/api.ts';
import { allVenues, venueOrgs } from '#lib/server/venues.ts';

/** Staff: every venue on Somos Sports, and the organizations a new one can be made for. */
export const GET = api(async ({ user }) => ({ venues: await allVenues(user), orgs: await venueOrgs(user) }));
