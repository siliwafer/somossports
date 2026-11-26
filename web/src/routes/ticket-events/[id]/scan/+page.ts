import { api } from '#lib/client/api.ts';
import type { ScanLogEntry, TicketEventDetail } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const [event, log] = await Promise.all([
		api.get<TicketEventDetail>(`/ticket-events/${params.id}`, fetch),
		api.get<{ sold: number; checkedIn: number; scans: ScanLogEntry[] }>(`/ticket-events/${params.id}/scans`, fetch)
	]);
	return { event, log };
};
