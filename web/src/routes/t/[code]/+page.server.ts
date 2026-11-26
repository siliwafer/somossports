import { error } from '@sveltejs/kit';
import { publicTicketEvent } from '#lib/server/tickets.ts';
import { ApiError } from '#lib/server/errors.ts';
import type { PageServerLoad } from './$types';

/** A ticket sale page: anyone can open it and buy, no sign-in. */
export const load: PageServerLoad = async ({ params }) => {
	try {
		return { event: await publicTicketEvent(params.code) };
	} catch (e) {
		if (e instanceof ApiError) error(404, 'These tickets aren’t on sale');
		throw e;
	}
};
