import { api } from '#lib/server/api.ts';
import { previewInvite } from '#lib/server/teams.ts';

export const GET = api(({ params }) => previewInvite(params.code!), { public: true });
