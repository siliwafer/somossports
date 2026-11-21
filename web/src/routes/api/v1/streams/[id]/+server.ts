import { api } from '#lib/server/api.ts';
import { endStream, getStream } from '#lib/server/streams.ts';

export const GET = api(({ user, params }) => getStream(user, params.id!));
/** Stop streaming; the recording processes in the background. */
export const DELETE = api(({ user, params }) => endStream(user, params.id!));
