import { api, origin } from '#lib/server/api.ts';
import { remindForm } from '#lib/server/forms.ts';

/** Body: { chat?: boolean }. Notifies everyone whose player hasn't signed; `chat` also posts in the parents chat. */
export const POST = api(({ user, params, body, url }) => remindForm(user, params.id!, body, origin(url)));
