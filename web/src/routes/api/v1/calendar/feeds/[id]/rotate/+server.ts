import { api, origin } from '#lib/server/api.ts';
import { rotateFeed } from '#lib/server/calendar.ts';

export const POST = api(({ user, url, params }) => rotateFeed(user, origin(url), params.id!));
