import { error } from '@sveltejs/kit';
import { publicOrg } from '#lib/server/publicpages.ts';
import { ApiError } from '#lib/server/errors.ts';
import type { PageServerLoad } from './$types';

/** A published league page: anyone can open it, no sign-in. */
export const load: PageServerLoad = async ({ params, setHeaders }) => {
	try {
		setHeaders({ 'cache-control': 'public, max-age=60' });
		return { org: await publicOrg(params.slug) };
	} catch (e) {
		if (e instanceof ApiError) error(404, 'This league page isn’t published');
		throw e;
	}
};
