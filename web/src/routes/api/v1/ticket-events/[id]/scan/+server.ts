import { api } from '#lib/server/api.ts';
import { scanTicket } from '#lib/server/checkin.ts';

/**
 * POST { code, gate?, mode?: entry | parking }: check a ticket in (wrong_kind when a parking pass is scanned at entry, or the other way round). code is the QR code's text, or the
 * 8-character code printed under it. Always answers 200 with { result, ok, message, … };
 * result is admitted, already_used, wrong_event, void, event_cancelled or not_found.
 */
export const POST = api(({ user, params, body }) => scanTicket(user, params.id!, body));
