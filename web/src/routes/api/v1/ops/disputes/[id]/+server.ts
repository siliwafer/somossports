import { api } from '#lib/server/api.ts';
import { noteDispute } from '#lib/server/disputes.ts';

/** Staff (finance): keep a note on a dispute. Body: { note } */
export const POST = api(async ({ user, params, body }) => {
	await noteDispute(user, params.id!, body.note);
});
