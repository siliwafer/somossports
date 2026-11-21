import { api } from '#lib/server/api.ts';
import { myRoles, saveRoles } from '#lib/server/roles.ts';

/** Your roles (parent, player, coach, ref, organizer), organizer-mode organizations and setup checklist. */
export const GET = api(({ user }) => myRoles(user));
/** Body: { roles: Role[] }. Saves what brought you here and finishes onboarding. */
export const PUT = api(({ user, body }) => saveRoles(user, body.roles));
