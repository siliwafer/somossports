import { api } from '#lib/server/api.ts';
import { trustQueue } from '#lib/server/ops.ts';
import { setTrust, setVerified } from '#lib/server/moderation.ts';

/** Staff: organizations and teams to look at (watched, frozen, disputed, reported, new and selling). */
export const GET = api(({ user }) => trustQueue(user));

/** Staff: { kind: org|team, id, trust: normal|watch|frozen, note? } or { kind, id, verified: boolean }. */
export const POST = api(async ({ user, body }) => {
	if ('verified' in body) await setVerified(user, body);
	else await setTrust(user, body);
});
