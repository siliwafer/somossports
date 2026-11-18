import { api } from '#lib/server/api.ts';
import { cancelRide } from '#lib/server/events.ts';

export const DELETE = api(({ user, params }) => cancelRide(user, params.id!));
