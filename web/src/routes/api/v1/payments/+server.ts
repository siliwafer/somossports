import { api } from '#lib/server/api.ts';
import { myPayments } from '#lib/server/payments.ts';

/** What you and your family owe and have paid (and league fees for teams you coach). */
export const GET = api(({ user }) => myPayments(user));
