import { api } from '#lib/server/api.ts';
import { notFound } from '#lib/server/errors.ts';
import { openShareLink } from '#lib/server/recruiting.ts';

/** A shared player profile, for whoever holds the link. Counts as an open. */
export const GET = api(async ({ params }) => (await openShareLink(params.token!)) ?? Promise.reject(notFound('This link has expired or was turned off')), { public: true });
