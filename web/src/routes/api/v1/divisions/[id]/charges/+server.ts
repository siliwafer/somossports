import { api } from '#lib/server/api.ts';
import { divisionCharges } from '#lib/server/payments.ts';

/** Organizer: registration fees and who has paid. */
export const GET = api(({ user, params }) => divisionCharges(user, params.id!));
