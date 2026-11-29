import { api, clientIp } from '#lib/server/api.ts';
import { formStatus, submitForm } from '#lib/server/forms.ts';

/** Staff: who has filled it in. */
export const GET = api(({ user, params }) => formStatus(user, params.id!));
/** Family: { playerId, answers: { fieldId: value }, signedName, consent: true, today: "YYYY-MM-DD" }. */
export const POST = api((event) => submitForm(event.user, event.params.id!, event.body, { ip: clientIp(event), userAgent: event.request.headers.get('user-agent') ?? undefined }));
