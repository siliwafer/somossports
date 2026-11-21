import { api } from '#lib/server/api.ts';
import { createDivision } from '#lib/server/orgs.ts';

/** Body: { name, ageGroup?, gender: coed|girls|boys|women|men|open, format: single_elim|round_robin, maxTeams? }. */
export const POST = api(({ user, params, body }) => createDivision(user, params.id!, body));
