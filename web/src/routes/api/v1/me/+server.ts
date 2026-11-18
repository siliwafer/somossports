import { api } from '#lib/server/api.ts';
import { publicUser, updatePreferences } from '#lib/server/households.ts';
import { myClubs } from '#lib/server/teams.ts';
import { userForToken } from '#lib/server/auth.ts';

export const GET = api(({ user }) => ({ user: publicUser(user), clubs: myClubs(user) }));

export const PATCH = api(({ user, body, locals }) => {
	updatePreferences(user, body);
	const fresh = userForToken(locals.token!)!;
	return { user: publicUser(fresh), clubs: myClubs(fresh) };
});
