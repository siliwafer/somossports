import type { RequestHandler } from '@sveltejs/kit';
import { get, dbKind } from '#lib/server/db.ts';

/** Railway health check: the app is up and can reach the database. */
export const GET: RequestHandler = async () => {
	try {
		await get('SELECT 1');
		return Response.json({ ok: true, db: await dbKind() }, { headers: { 'cache-control': 'no-store' } });
	} catch {
		return Response.json({ ok: false }, { status: 503 });
	}
};
