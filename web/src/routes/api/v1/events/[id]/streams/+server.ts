import { api } from '#lib/server/api.ts';
import { startStream } from '#lib/server/streams.ts';

/** Go live. Body: { title?, simulate? (development: test pattern instead of a camera) }. */
export const POST = api(({ user, params, body }) => startStream(user, params.id!, body));
