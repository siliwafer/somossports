import { api } from '#lib/server/api.ts';
import { deleteCharge, getCharge } from '#lib/server/payments.ts';

export const GET = api(({ user, params }) => getCharge(user, params.id!));
export const DELETE = api(({ user, params }) => deleteCharge(user, params.id!));
