import { api } from '#lib/client/api.ts';
import type { Today } from '#lib/types.ts';
import type { PageLoad } from './$types';

// "Today" is the viewer's day, so it's worked out in the browser, never on the server (which runs in UTC).
export const ssr = false;

export const load: PageLoad = async ({ fetch }) => {
	const start = new Date();
	start.setHours(0, 0, 0, 0);
	// Midnight to midnight on the calendar (a daylight-saving day is 23 or 25 hours).
	const end = new Date(start);
	end.setDate(end.getDate() + 1);
	return { today: await api.get<Today>(`/today?from=${start.toISOString()}&to=${end.toISOString()}`, fetch) };
};
