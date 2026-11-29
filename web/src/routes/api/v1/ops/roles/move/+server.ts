import { api } from '#lib/server/api.ts';
import { moveRole } from '#lib/server/ops.ts';

/** Staff: move a coaching or admin role to the right account. Body: { fromUserId, toUserId, scope: team|club|org, scopeId } */
export const POST = api(async ({ user, body }) => {
	await moveRole(user, body);
});
