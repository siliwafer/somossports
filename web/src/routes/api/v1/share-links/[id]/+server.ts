import { api } from '#lib/server/api.ts';
import { revokeShareLink } from '#lib/server/recruiting.ts';

export const DELETE = api(({ user, params }) => revokeShareLink(user, params.id!));
