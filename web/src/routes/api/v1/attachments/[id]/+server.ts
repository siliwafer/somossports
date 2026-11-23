import type { RequestHandler } from './$types';
import { attachmentBytes } from '#lib/server/chat.ts';

/** A photo or document sent in chat. Only reachable with the signed URL handed to the conversation's members. */
export const GET: RequestHandler = async ({ params, url }) => {
	const a = await attachmentBytes(params.id, url.searchParams.get('t'));
	if (!a) return new Response('Not found', { status: 404 });
	// Photos show inline; documents always download, so nothing sent in chat runs in the page.
	const disposition = a.kind === 'photo' ? 'inline' : 'attachment';
	return new Response(new Uint8Array(a.bytes), {
		headers: {
			'content-type': a.kind === 'photo' ? a.type : a.type === 'application/pdf' ? 'application/pdf' : 'application/octet-stream',
			'content-disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; sandbox",
			'cache-control': 'private, max-age=86400'
		}
	});
};
