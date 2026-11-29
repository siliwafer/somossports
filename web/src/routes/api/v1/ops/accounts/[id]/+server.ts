import { api, origin } from '#lib/server/api.ts';
import { badRequest } from '#lib/server/errors.ts';
import { accountDetail, changeEmail, deleteAccountForUser, detachGuardian, resendVerification, sendPasswordReset, signOutEverywhere } from '#lib/server/ops.ts';
import { banUser, suspendUser, unbanUser, unsuspendUser, warnUser } from '#lib/server/moderation.ts';

/** Staff: everything about one account. */
export const GET = api(({ user, params }) => accountDetail(user, params.id!));

/**
 * Staff act on the account. Body: { action, ... }
 *  signout | verify | reset | email {email} | detach | warn {message} | suspend {days, reason} |
 *  unsuspend | ban {reason} | unban | delete {confirmEmail}
 */
export const POST = api(async ({ user, params, body, url }) => {
	const uid = params.id!;
	const base = origin(url);
	switch (body.action) {
		case 'signout': await signOutEverywhere(user, uid); break;
		case 'verify': await resendVerification(user, uid, base); break;
		case 'reset': await sendPasswordReset(user, uid, base); break;
		case 'email': await changeEmail(user, uid, body.email, base); break;
		case 'detach': await detachGuardian(user, uid); break;
		case 'warn': await warnUser(user, uid, body); break;
		case 'suspend': await suspendUser(user, uid, body); break;
		case 'unsuspend': await unsuspendUser(user, uid); break;
		case 'ban': await banUser(user, uid, body); break;
		case 'unban': await unbanUser(user, uid); break;
		case 'delete': await deleteAccountForUser(user, uid, body.confirmEmail); return { deleted: true };
		default: throw badRequest('Unknown action');
	}
	return accountDetail(user, uid);
});
