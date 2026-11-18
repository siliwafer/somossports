import { api } from '#lib/server/api.ts';
import { offerRide } from '#lib/server/events.ts';

export const POST = api(({ user, params, body }) => offerRide(user, params.id!, body as any));
