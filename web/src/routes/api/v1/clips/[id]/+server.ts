import { api } from '#lib/server/api.ts';
import { deleteClip, getClip } from '#lib/server/streams.ts';

export const GET = api(({ user, params }) => getClip(user, params.id!));
export const DELETE = api(({ user, params }) => deleteClip(user, params.id!));
