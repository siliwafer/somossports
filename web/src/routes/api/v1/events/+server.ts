import { api } from '#lib/server/api.ts';
import { listEvents, type ListScope } from '#lib/server/events.ts';

/** GET /api/v1/events?from=ISO&to=ISO&scope=all|household|player|team|mine&scopeId=… */
export const GET = api(({ user, url }) =>
	listEvents(user, {
		from: url.searchParams.get('from') ?? undefined,
		to: url.searchParams.get('to') ?? undefined,
		scope: (url.searchParams.get('scope') as ListScope) ?? 'all',
		scopeId: url.searchParams.get('scopeId')
	})
);
