import { api } from '#lib/client/api.ts';
import type { Notification } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => api.get<{ unread: number; items: Notification[] }>('/notifications', fetch);
