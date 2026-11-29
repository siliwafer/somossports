import { api } from '#lib/server/api.ts';
import { deleteForm, getForm, updateForm } from '#lib/server/forms.ts';

export const GET = api(({ user, params }) => getForm(user, params.id!));
/** Staff: { title?, body?, fields? }, until someone signs it. */
export const PATCH = api(({ user, params, body }) => updateForm(user, params.id!, body));
export const DELETE = api(({ user, params }) => deleteForm(user, params.id!));
