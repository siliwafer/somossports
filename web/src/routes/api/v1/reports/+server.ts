import { api } from '#lib/server/api.ts';
import { listReports } from '#lib/server/chat.ts';
import { fileReport } from '#lib/server/moderation.ts';

/** Reported messages you review. */
export const GET = api(({ user }) => listReports(user));

/**
 * Report a person, team, club, organization, post, clip or ticketed event to Somos Sports.
 * Body: { targetKind: user|team|club|org|post|clip|ticket_event, targetId, category: abuse|child_safety|fraud|spam|impersonation|other, reason }
 */
export const POST = api(({ user, body }) => fileReport(user, body));
