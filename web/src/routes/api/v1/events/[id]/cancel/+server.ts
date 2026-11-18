import { api } from '#lib/server/api.ts';
import { cancelEvent } from '#lib/server/events.ts';

export const POST = api(({ user, params, body }) => cancelEvent(user, params.id!, body.reason ?? null, !!body.weather));
