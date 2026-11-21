import { api } from '#lib/server/api.ts';
import { createForm, teamForms } from '#lib/server/forms.ts';

export const GET = api(({ user, params }) => teamForms(user, params.id!));
/** Coach: { kind: 'waiver'|'medical'|'custom', title?, body?, fields? }. */
export const POST = api(({ user, params, body }) => createForm(user, { teamId: params.id! }, body));
