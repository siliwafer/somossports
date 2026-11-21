import { api } from '#lib/server/api.ts';
import { createForm, leagueForms } from '#lib/server/forms.ts';

export const GET = api(({ user, params }) => leagueForms(user, params.id!));
/** Organization admin: a form every player in the league fills in. */
export const POST = api(({ user, params, body }) => createForm(user, { leagueId: params.id! }, body));
