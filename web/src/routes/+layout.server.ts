import { redirect } from '@sveltejs/kit';
import { publicUser } from '#lib/server/households.ts';
import { myClubs } from '#lib/server/teams.ts';
import { myRoles } from '#lib/server/roles.ts';
import { signupsOpen } from '#lib/server/accounts.ts';
import { staffRole } from '#lib/server/staff.ts';
import type { LayoutServerLoad } from './$types';

/** Pages anyone can open without signing in. */
const PUBLIC = ['/login', '/signup', '/join', '/forgot', '/reset', '/verify', '/consent', '/privacy', '/terms', '/dev', '/l', '/r', '/link', '/t', '/signed'];

export const load: LayoutServerLoad = async ({ locals, url }) => {
	// The home page is public: signed-out visitors get the landing page.
	const isPublic = url.pathname === '/' || PUBLIC.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'));
	if (!locals.user) {
		if (!isPublic) redirect(303, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
		return { user: null, clubs: [], roles: null, locale: locals.locale, localeChoice: null, signupsOpen: signupsOpen(), ops: null, viewingAs: null };
	}
	const roles = await myRoles(locals.user);
	// New accounts first say what brought them here.
	if (!roles.onboarded && !isPublic && url.pathname !== '/welcome') redirect(303, '/welcome');
	return {
		user: await publicUser(locals.user),
		clubs: await myClubs(locals.user),
		roles,
		locale: locals.locale,
		localeChoice: locals.user.locale ?? null,
		signupsOpen: signupsOpen(),
		// Somos Sports staff get the console; while viewing as someone, a banner instead.
		ops: locals.staffUser ? null : staffRole(locals.user),
		viewingAs: locals.staffUser ? { id: locals.user.id, name: locals.user.name, staff: locals.staffUser.name } : null
	};
};
