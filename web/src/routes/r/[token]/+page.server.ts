import { error } from '@sveltejs/kit';
import { openShareLink } from '#lib/server/recruiting.ts';
import type { PageServerLoad } from './$types';

/** A player profile shared with one scout or coach. No sign-in; the link is the key. */
export const load: PageServerLoad = async ({ params, setHeaders, request }) => {
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' });
	// Link previews (Slack, iMessage) shouldn't count as the scout opening it.
	const bot = /bot|preview|slack|facebookexternalhit|whatsapp|telegram|discord/i.test(request.headers.get('user-agent') ?? '');
	const profile = await openShareLink(params.token, { count: !bot });
	if (!profile) error(404, 'This link has expired or was turned off');
	return { profile };
};
