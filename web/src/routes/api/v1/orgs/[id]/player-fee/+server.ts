import { api } from '#lib/server/api.ts';
import { orgPlayerFee, setOrgPlayerFee } from '#lib/server/payments.ts';

/** The organization's per-player registration fee, and (admins) who has paid this period. */
export const GET = api(({ user, params }) => orgPlayerFee(user, params.id!));

/** Admins: { feeCents, until } sets it (until = the date it's good through); { feeCents: null } turns it off. */
export const PUT = api(({ user, params, body }) => setOrgPlayerFee(user, params.id!, body));
