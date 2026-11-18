import { api } from '#lib/server/api.ts';
import { joinRide } from '#lib/server/events.ts';

export const POST = api(({ user, params, body }) => joinRide(user, params.id!, String(body.playerId ?? '')));
