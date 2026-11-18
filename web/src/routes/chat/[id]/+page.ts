import { api } from '#lib/client/api.ts';
import type { Channel, Message } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const [channel, messages] = await Promise.all([
		api.get<Channel>(`/channels/${params.id}`, fetch),
		api.get<Message[]>(`/channels/${params.id}/messages?limit=100`, fetch)
	]);
	return { channel, messages };
};
