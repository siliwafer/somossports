import { api } from '#lib/client/api.ts';
import type { RefGame, RefProfile } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => api.get<{ profile: RefProfile | null; games: RefGame[] }>('/refs/me', fetch);
