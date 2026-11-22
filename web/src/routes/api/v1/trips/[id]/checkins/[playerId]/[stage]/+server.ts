import { api } from '#lib/server/api.ts';
import { undoCheckIn } from '#lib/server/trips.ts';

export const DELETE = api(({ user, params }) => undoCheckIn(user, params.id!, params.playerId!, params.stage!));
