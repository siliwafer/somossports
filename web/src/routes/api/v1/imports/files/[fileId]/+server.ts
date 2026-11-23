import type { RequestHandler } from './$types';
import { api } from '#lib/server/api.ts';
import { deleteFile, importFileBytes, saveProposal } from '#lib/server/imports.ts';

/** The uploaded file, with the signed link from the import. Always a download. */
export const GET: RequestHandler = async ({ params, url }) => {
	const f = await importFileBytes(params.fileId, url.searchParams.get('t'));
	if (!f) return new Response('Not found', { status: 404 });
	return new Response(new Uint8Array(f.bytes), {
		headers: {
			'content-type': 'application/octet-stream',
			'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; sandbox",
			'cache-control': 'private, no-store'
		}
	});
};
/** Body: { proposal } (edited rows) or { kind }. */
export const PATCH = api(({ user, params, body }) => saveProposal(user, params.fileId, body), { maxBody: 2 * 1024 * 1024 });
export const DELETE = api(({ user, params }) => deleteFile(user, params.fileId));
