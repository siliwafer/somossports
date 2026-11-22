import { api } from '#lib/server/api.ts';
import { requireEvent } from '#lib/server/events.ts';
import { tripForEvent } from '#lib/server/trips.ts';

/** The trip this event is part of, or null. */
export const GET = api(async ({ user, params }) => {
	await requireEvent(user, params.id!);
	return { trip: await tripForEvent(user, params.id!) };
});
