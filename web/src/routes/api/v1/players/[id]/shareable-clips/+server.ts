import { api } from '#lib/server/api.ts';
import { shareableClips } from '#lib/server/recruiting.ts';

export const GET = api(({ user, params }) => shareableClips(user, params.id!));
