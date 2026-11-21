import { api } from '#lib/server/api.ts';
import { createSubRequest, subRequestsForEvent } from '#lib/server/subs.ts';
import { eventDetail } from '#lib/server/events.ts';

export const GET = api(async ({ user, params }) => {
	await eventDetail(user, params.id!); // access check
	return subRequestsForEvent(user, params.id!);
});
/** Body: { spots?, position?, note? }. */
export const POST = api(({ user, params, body }) => createSubRequest(user, params.id!, body));
