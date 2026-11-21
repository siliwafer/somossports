import { api } from '#lib/client/api.ts';
import type { Today } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const start = new Date();
	start.setHours(0, 0, 0, 0);
	const end = new Date(start.getTime() + 86400_000);
	return { today: await api.get<Today>(`/today?from=${start.toISOString()}&to=${end.toISOString()}`, fetch) };
};
