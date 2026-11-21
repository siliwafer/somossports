import { api } from '#lib/server/api.ts';
import { deleteForm, getForm } from '#lib/server/forms.ts';

export const GET = api(({ user, params }) => getForm(user, params.id!));
export const DELETE = api(({ user, params }) => deleteForm(user, params.id!));
