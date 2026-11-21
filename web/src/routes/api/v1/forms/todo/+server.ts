import { api } from '#lib/server/api.ts';
import { formTodos } from '#lib/server/forms.ts';

/** Forms still to fill in for your players. */
export const GET = api(({ user }) => formTodos(user));
