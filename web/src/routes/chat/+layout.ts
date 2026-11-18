import { api } from '#lib/client/api.ts';
import type { Channel } from '#lib/types.ts';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ fetch, depends }) => {
	depends('app:channels');
	return { channels: await api.get<Channel[]>('/channels', fetch) };
};
