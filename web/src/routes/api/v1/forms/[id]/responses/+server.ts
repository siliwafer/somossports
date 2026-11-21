import { api } from '#lib/server/api.ts';
import { formStatus, submitForm } from '#lib/server/forms.ts';

/** Staff: who has filled it in. */
export const GET = api(({ user, params }) => formStatus(user, params.id!));
/** Family: { playerId, answers: { fieldId: value }, signedName }. */
export const POST = api(({ user, params, body }) => submitForm(user, params.id!, body));
