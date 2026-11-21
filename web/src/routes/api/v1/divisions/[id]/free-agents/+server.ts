import { api } from '#lib/server/api.ts';
import { divisionFreeAgents, signUpFreeAgent } from '#lib/server/roles.ts';

/** Organizer: players waiting for a team. */
export const GET = api(({ user, params }) => divisionFreeAgents(user, params.id!));
/** Sign up on your own. Body: { playerId?, positions?, note? }. */
export const POST = api(({ user, params, body }) => signUpFreeAgent(user, params.id!, body));
