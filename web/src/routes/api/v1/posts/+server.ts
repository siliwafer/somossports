import { api } from '#lib/server/api.ts';
import { createPost } from '#lib/server/streams.ts';

/** Body: { clipId, caption?, visibility: family | public }. */
export const POST = api(({ user, body }) => createPost(user, body));
