import { api } from '#lib/server/api.ts';
import { declineLink } from '#lib/server/links.ts';

/** “These aren't my kids”, from the person the link was emailed to. */
export const POST = api(({ user, params }) => declineLink(user, params.code!));
