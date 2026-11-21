import { api } from '#lib/server/api.ts';
import { deleteMarker } from '#lib/server/streams.ts';

export const DELETE = api(({ user, params }) => deleteMarker(user, params.id!));
