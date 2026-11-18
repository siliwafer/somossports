import { api } from '#lib/server/api.ts';
import { feedEvents } from '#lib/server/calendar.ts';
import type { FeedScope } from '#lib/types.ts';

/**
 * Events for "Instant sync": the iOS (EventKit) and Android (CalendarContract)
 * apps fetch this and write events straight into the phone's calendar.
 * GET ?scope=household|player|team|mine&scopeId=…
 */
export const GET = api(({ user, url }) =>
	feedEvents(user, (url.searchParams.get('scope') as FeedScope) ?? 'household', url.searchParams.get('scopeId'))
);
