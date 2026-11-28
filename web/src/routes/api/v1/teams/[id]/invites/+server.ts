import { api } from '#lib/server/api.ts';
import { rotateInvite } from '#lib/server/teams.ts';

/** Issue a new family or staff invite code (the old one stops working). Body: { kind, role?: coach | manager }. */
export const POST = api(({ user, params, body }) => rotateInvite(user, params.id!, body.kind === 'staff' ? 'staff' : 'family', body.role === 'manager' ? 'manager' : 'coach'));
