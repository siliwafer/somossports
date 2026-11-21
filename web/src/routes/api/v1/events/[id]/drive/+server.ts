import { api } from '#lib/server/api.ts';
import { driveTime } from '#lib/server/travel.ts';

/** Drive time and when to leave. ?lat&lng from the device, else your saved home address. */
export const GET = api(({ user, params, url }) => driveTime(user, params.id!, { lat: url.searchParams.get('lat'), lng: url.searchParams.get('lng') }));
