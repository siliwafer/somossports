import { api } from '#lib/server/api.ts';
import { deletePost, updatePost } from '#lib/server/streams.ts';

export const PATCH = api(({ user, params, body }) => updatePost(user, params.id!, body));
export const DELETE = api(({ user, params }) => deletePost(user, params.id!));
