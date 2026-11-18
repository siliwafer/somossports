import { api } from '#lib/server/api.ts';
import { run, now } from '#lib/server/db.ts';
import { badRequest } from '#lib/server/errors.ts';

/** Register an APNs / FCM token for push. Body: { token, platform: 'ios' | 'android' } */
export const POST = api(async ({ user, body }) => {
	if (typeof body.token !== 'string' || body.token.length > 500 || !['ios', 'android', 'web'].includes(body.platform))
		throw badRequest('token and platform are required');
	await run(
		`INSERT INTO devices (token, user_id, platform, updated_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform, updated_at = excluded.updated_at`,
		body.token,
		user.id,
		body.platform,
		now()
	);
});

export const DELETE = api(async ({ user, url }) => {
	await run('DELETE FROM devices WHERE token = ? AND user_id = ?', url.searchParams.get('token') ?? '', user.id);
});
