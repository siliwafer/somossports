import { api } from '#lib/server/api.ts';
import { scannableEvents } from '#lib/server/checkin.ts';

/** Ticketed events you can scan for (admins, ticketing staff and scanners). */
export const GET = api(({ user }) => scannableEvents(user));
