import { api } from '#lib/server/api.ts';
import { removeGuardian } from '#lib/server/households.ts';

/** Take a co-guardian out of the family (they keep their login, with no kids). */
export const DELETE = api(({ user, params }) => removeGuardian(user, params.id!));
