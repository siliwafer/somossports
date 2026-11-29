import { api } from '#lib/server/api.ts';
import { opsSupplyRequests } from '#lib/server/supplies.ts';

/** Staff: wristband and badge requests to quote and order. ?status=open leaves out delivered and cancelled ones. */
export const GET = api(({ user, url }) => opsSupplyRequests(user, url.searchParams.get('status')));
