import { api } from '#lib/server/api.ts';
import { leaveRide } from '#lib/server/events.ts';

export const DELETE = api(({ user, params }) => leaveRide(user, params.id!, params.playerId!));
