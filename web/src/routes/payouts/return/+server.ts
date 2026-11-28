import { redirect, type RequestHandler } from '@sveltejs/kit';
import { origin } from '#lib/server/api.ts';
import { onboardingReturned, payeeKind } from '#lib/server/payouts.ts';

/** Stripe sends people here after its sign-up (or when a sign-up link has expired). */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) redirect(303, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	const to = await onboardingReturned(locals.user, payeeKind(url.searchParams.get('kind')), url.searchParams.get('id') ?? '', url.searchParams.has('again'), origin(url));
	redirect(303, to);
};
