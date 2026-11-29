import { api, origin } from '#lib/server/api.ts';
import { signedCopy } from '#lib/server/formpdf.ts';

/** A signed form as a PDF, with its signing certificate. Staff of the form, or the family. ?download=1 saves it. */
export const GET = api(async ({ user, params, url }) => {
	const { bytes, filename } = await signedCopy(user, params.id!, origin(url));
	return new Response(new Uint8Array(bytes), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `${url.searchParams.get('download') ? 'attachment' : 'inline'}; filename="${filename.replace(/"/g, '')}"`,
			'cache-control': 'no-store'
		}
	});
});
