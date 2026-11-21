import { api } from '#lib/server/api.ts';
import { setHomeAddress } from '#lib/server/travel.ts';

/** Body: { address } (empty clears it). Where drive times start when the device doesn't share its location. */
export const PUT = api(({ user, body }) => setHomeAddress(user, body.address));
