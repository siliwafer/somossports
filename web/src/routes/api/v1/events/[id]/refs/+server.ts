import { api } from '#lib/server/api.ts';
import { refsOnEvent } from '#lib/server/refs.ts';
import { eventDetail } from '#lib/server/events.ts';

export const GET = api(async ({ user, params }) => {
	await eventDetail(user, params.id!); // access check
	return refsOnEvent(params.id!);
});
