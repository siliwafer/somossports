import { api } from '#lib/server/api.ts';
import { listStaff, setStaff } from '#lib/server/ops.ts';

/** Staff: who's on the team and their roles. */
export const GET = api(({ user }) => listStaff(user));

/** Admins: { email, role: support|moderator|finance|admin|null }. */
export const POST = api(({ user, body }) => setStaff(user, body));
