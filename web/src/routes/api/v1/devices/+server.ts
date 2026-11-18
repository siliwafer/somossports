import { api } from '#lib/server/api.ts';
import { run, now } from '#lib/server/db.ts';
import { badRequest } from '#lib/server/errors.ts';
import { sha256 } from '#lib/server/auth.ts';

/**
 * Register an APNs / FCM token for push.
 * Body: { token, platform: 'ios' | 'android', environment?: 'production' | 'sandbox' }
 * (iOS debug builds from Xcode get sandbox tokens.)
 */
export const POST = api(async ({ user, body, locals }) => {
	if (typeof body.token !== 'string' || !body.token || body.token.length > 500 || !['ios', 'android'].includes(body.platform))
		throw badRequest('token and platform are required');
	const environment = body.environment ?? 'production';
	if (!['production', 'sandbox'].includes(environment)) throw badRequest('environment must be production or sandbox');
	// A token belongs to one app install: signing in as someone else on the same phone moves it.
	await run(
		`INSERT INTO devices (token, user_id, session_hash, platform, environment, updated_at) VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, session_hash = excluded.session_hash,
		   platform = excluded.platform, environment = excluded.environment, updated_at = excluded.updated_at`,
		body.token,
		user.id,
		sha256(locals.token!),
		body.platform,
		environment,
		now()
	);
});

export const DELETE = api(async ({ user, url }) => {
	await run('DELETE FROM devices WHERE token = ? AND user_id = ?', url.searchParams.get('token') ?? '', user.id);
});
