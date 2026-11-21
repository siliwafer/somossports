import { api } from '#lib/server/api.ts';
import { createClip } from '#lib/server/streams.ts';

/** Body: { startSeconds, endSeconds, title? }. Up to 3 minutes; cut in the background. */
export const POST = api(({ user, params, body }) => createClip(user, params.id!, body));
