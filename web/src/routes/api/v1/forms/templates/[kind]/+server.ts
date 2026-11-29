import { api } from '#lib/server/api.ts';
import { formTemplate } from '#lib/server/forms.ts';

/** The built-in waiver or medical form (or a blank one), to start the editor from. */
export const GET = api(({ params }) => formTemplate(params.kind));
