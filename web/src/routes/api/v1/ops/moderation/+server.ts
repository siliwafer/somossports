import { api } from '#lib/server/api.ts';
import { moderationQueue } from '#lib/server/moderation.ts';

/** Staff: reports waiting (?status=closed for handled ones), child safety and fraud first. */
export const GET = api(({ user, url }) => moderationQueue(user, url.searchParams.get('status') === 'closed' ? 'closed' : 'open'));
