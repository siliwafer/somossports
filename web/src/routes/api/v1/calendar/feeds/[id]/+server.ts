import { api, origin } from '#lib/server/api.ts';
import { deleteFeed, updateFeed } from '#lib/server/calendar.ts';

export const PATCH = api(({ user, url, params, body }) => updateFeed(user, origin(url), params.id!, body));
export const DELETE = api(({ user, params }) => deleteFeed(user, params.id!));
