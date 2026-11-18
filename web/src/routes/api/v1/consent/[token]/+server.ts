import { api } from '#lib/server/api.ts';
import { previewConsent } from '#lib/server/households.ts';
import { notFound } from '#lib/server/errors.ts';

/** What the parental-consent page shows before the guardian confirms. */
export const GET = api(async ({ params }) => {
	const p = await previewConsent(params.token!);
	if (!p) throw notFound('This consent link has expired or was already used');
	return p;
}, { public: true });
