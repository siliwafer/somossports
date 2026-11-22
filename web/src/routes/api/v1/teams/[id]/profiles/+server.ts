import { api } from '#lib/server/api.ts';
import { rosterProfiles } from '#lib/server/profiles.ts';

/** Staff: the roster with the private details each player shared with this team. */
export const GET = api(({ user, params }) => rosterProfiles(user, params.id!));
