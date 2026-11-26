import { api } from '#lib/client/api.ts';
import type { ScanEvent } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => ({ events: await api.get<ScanEvent[]>('/me/scan-events', fetch) });
