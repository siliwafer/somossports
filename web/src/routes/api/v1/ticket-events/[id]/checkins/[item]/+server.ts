import { api } from '#lib/server/api.ts';
import { undoCheckIn } from '#lib/server/checkin.ts';

/** Undo a check-in made by mistake. */
export const DELETE = api(({ user, params }) => undoCheckIn(user, params.id!, params.item!));
