import { api } from '#lib/server/api.ts';
import { placeFreeAgent, withdrawFreeAgent } from '#lib/server/roles.ts';

/** Organizer: place the player on a team. Body: { teamId }. */
export const POST = api(({ user, params, body }) => placeFreeAgent(user, params.id!, body.teamId));
/** Withdraw your sign-up. */
export const DELETE = api(({ user, params }) => withdrawFreeAgent(user, params.id!));
