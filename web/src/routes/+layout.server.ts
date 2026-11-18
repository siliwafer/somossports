import { redirect } from '@sveltejs/kit';
import { publicUser } from '#lib/server/households.ts';
import { myClubs } from '#lib/server/teams.ts';
import type { LayoutServerLoad } from './$types';

const PUBLIC = ['/login', '/signup', '/join'];

export const load: LayoutServerLoad = ({ locals, url }) => {
	const isPublic = PUBLIC.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'));
	if (!locals.user) {
		if (!isPublic) redirect(303, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
		return { user: null, clubs: [] };
	}
	return { user: publicUser(locals.user), clubs: myClubs(locals.user) };
};
