import { api } from '#lib/server/api.ts';
import { publicUser, updatePreferences } from '#lib/server/households.ts';
import { myClubs } from '#lib/server/teams.ts';
import { loadUser } from '#lib/server/auth.ts';

export const GET = api(async ({ user }) => ({ user: await publicUser(user), clubs: await myClubs(user) }));

export const PATCH = api(async ({ user, body }) => {
	await updatePreferences(user, body);
	const fresh = (await loadUser(user.id))!;
	return { user: await publicUser(fresh), clubs: await myClubs(fresh) };
});
