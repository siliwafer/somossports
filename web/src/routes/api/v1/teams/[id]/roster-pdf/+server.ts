import { api } from '#lib/server/api.ts';
import { parseFields, rosterPdf } from '#lib/server/rosterpdf.ts';

/** Staff: a printable roster. ?fields=photo,position,birthdate,school,grad,gpa,email,phone&note=… */
export const GET = api(async ({ user, params, url }) => {
	const { bytes, filename } = await rosterPdf(user, params.id!, parseFields(url.searchParams.get('fields')), { note: url.searchParams.get('note')?.slice(0, 200) });
	return new Response(new Uint8Array(bytes), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `${url.searchParams.get('download') ? 'attachment' : 'inline'}; filename="${filename}"`,
			'cache-control': 'no-store'
		}
	});
});
