import { api, origin } from '#lib/server/api.ts';
import { createFeed, listFeeds } from '#lib/server/calendar.ts';

export const GET = api(({ user, url }) => listFeeds(user, origin(url)));
export const POST = api(({ user, url, body }) => createFeed(user, origin(url), body as any));
