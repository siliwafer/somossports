import { api } from '#lib/server/api.ts';
import { scanLog } from '#lib/server/checkin.ts';

/** The latest scans at this event, and how many are in. ?mode=parking counts cars instead of people. */
export const GET = api(({ user, params, url }) => scanLog(user, params.id!, url.searchParams.get('mode') === 'parking' ? 'parking' : 'entry'));
