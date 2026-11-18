import { redirect } from '@sveltejs/kit';
import { publicUser } from '#lib/server/households.ts';
import { myClubs } from '#lib/server/teams.ts';
import type { LayoutServerLoad } from './$types';

/** Pages anyone can open without signing in. */
const PUBLIC = ['/login', '/signup', '/join', '/forgot', '/reset', '/verify', '/consent', '/privacy', '/terms', '/dev'];

export const load: LayoutServerLoad = async ({ locals, url }) => {
	const isPublic = PUBLIC.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'));
	if (!locals.user) {
		if (!isPublic) redirect(303, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
		return { user: null, clubs: [] };
	}
	return { user: await publicUser(locals.user), clubs: await myClubs(locals.user) };
};
