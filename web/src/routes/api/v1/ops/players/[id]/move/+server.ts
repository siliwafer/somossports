import { api } from '#lib/server/api.ts';
import { movePlayer } from '#lib/server/ops.ts';

/** Staff: move a player (roster spots, RSVPs, unpaid dues) to the right family. Body: { toUserId } or { householdId } */
export const POST = api(async ({ user, params, body }) => {
	await movePlayer(user, params.id!, body);
});
