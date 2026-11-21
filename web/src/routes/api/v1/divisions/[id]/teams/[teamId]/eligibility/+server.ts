import { api } from '#lib/server/api.ts';
import { eligibility } from '#lib/server/forms.ts';

export const GET = api(({ params }) => eligibility(params.id!, params.teamId!));
