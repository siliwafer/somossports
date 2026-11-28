/**
 * Transactional email: address verification, password reset, and parental
 * consent notices.
 *
 *  - Production: set RESEND_API_KEY and EMAIL_FROM (a sender on a domain
 *    verified in Resend), e.g. EMAIL_FROM="Somos Sports <no-reply@yourdomain.com>".
 *  - Development/tests: emails are printed to the server log (with their
 *    links) and kept in `outbox` so tests can read them.
 */

export interface Email {
	to: string;
	subject: string;
	text: string;
	html: string;
	/** Files to attach (Resend takes base64 content). */
	attachments?: { filename: string; content: Buffer }[];
	replyTo?: string;
}

/** Emails sent in development/test, newest last. */
export const outbox: Email[] = [];

export function emailConfigured() {
	return !!process.env.RESEND_API_KEY;
}

export async function sendEmail(email: Email) {
	if (!process.env.RESEND_API_KEY) {
		if (process.env.NODE_ENV === 'production' && !(process.env.SOMOSSPORTS_ALLOW_EMAIL_LOG || process.env.TEAMLEDGER_ALLOW_EMAIL_LOG)) { // TEAMLEDGER_ is the pre-rename name, still set on production
			throw new Error('RESEND_API_KEY is not set: cannot send email in production');
		}
		outbox.push(email);
		if (outbox.length > 200) outbox.shift();
		if (process.env.NODE_ENV !== 'test') console.info(`[email] to ${email.to}: ${email.subject}\n${email.text}\n`);
		return;
	}
	const res = await fetch('https://api.resend.com/emails', {
		method: 'POST',
		headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
		body: JSON.stringify({
			from: process.env.EMAIL_FROM ?? 'Somos Sports <no-reply@somossports.com>',
			to: [email.to],
			subject: email.subject,
			text: email.text,
			html: email.html,
			reply_to: email.replyTo || process.env.EMAIL_REPLY_TO || undefined,
			attachments: email.attachments?.map((a) => ({ filename: a.filename, content: a.content.toString('base64') }))
		})
	});
	if (!res.ok) throw new Error(`Email send failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
}

// ---------- Templates ----------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(paragraphs: string[], button?: { label: string; url: string }, footer?: string) {
	const text = [...paragraphs, button ? `${button.label}: ${button.url}` : '', footer ?? ''].filter(Boolean).join('\n\n');
	const html = `<!doctype html><html><body style="margin:0;background:#f5f5f4;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#1c1917">
<div style="max-width:520px;margin:0 auto;padding:32px 20px">
<div style="font-weight:700;font-size:18px;margin-bottom:24px">Somos Sports</div>
<div style="background:#fff;border-radius:12px;padding:28px">
${paragraphs.map((p) => `<p style="margin:0 0 16px;line-height:1.5">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}
${button ? `<p style="margin:24px 0 8px"><a href="${esc(button.url)}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${esc(button.label)}</a></p>
<p style="margin:0;font-size:12px;color:#78716c;word-break:break-all">Or open this link: ${esc(button.url)}</p>` : ''}
</div>
${footer ? `<p style="font-size:12px;color:#78716c;line-height:1.5;margin-top:20px">${esc(footer)}</p>` : ''}
</div></body></html>`;
	return { text, html };
}

const IGNORE = "If you didn't ask for this, you can ignore this email.";

export function verifyEmail(to: string, name: string, url: string): Email {
	return {
		to,
		subject: 'Confirm your email for Somos Sports',
		...layout(
			[`Hi ${name.split(' ')[0]},`, 'Please confirm this is your email address. The link works for 3 days.'],
			{ label: 'Confirm email', url },
			IGNORE
		)
	};
}

export function resetPassword(to: string, name: string, url: string): Email {
	return {
		to,
		subject: 'Reset your Somos Sports password',
		...layout(
			[`Hi ${name.split(' ')[0]},`, 'Someone asked to reset the password for this account. The link works for 1 hour and can be used once.'],
			{ label: 'Choose a new password', url },
			`${IGNORE} Your password won't change.`
		)
	};
}

export function passwordChanged(to: string, name: string, supportUrl: string): Email {
	return {
		to,
		subject: 'Your Somos Sports password was changed',
		...layout(
			[
				`Hi ${name.split(' ')[0]},`,
				'The password for your Somos Sports account was just changed, and every device was signed out.',
				`If this wasn't you, reset your password now at ${supportUrl} and contact us.`
			]
		)
	};
}

/**
 * Direct notice to a parent (COPPA, 16 CFR 312.4(c)): what we collect from the
 * child, why, that it isn't disclosed, and how to review, delete or revoke.
 */
export function consentRequest(to: string, guardian: string, child: string, childEmail: string, url: string, privacyUrl: string): Email {
	return {
		to,
		subject: `Your consent is needed for ${child}'s Somos Sports login`,
		...layout(
			[
				`Hi ${guardian.split(' ')[0]},`,
				`You asked to create a Somos Sports login for ${child}, who is under 13. US law (COPPA) requires your verified consent first.`,
				`What we collect from ${child}: the email address ${childEmail} and a password, used only so ${child} can sign in. ` +
					`Everything else on ${child}'s profile (name, birthday, teams) is information you entered.`,
				`What ${child} can do: see the family schedule and their teams. ${child} cannot send or receive messages, ` +
					`cannot RSVP, and has no public profile. We do not show ${child}'s information to anyone outside their teams, ` +
					'and we never sell it or use it for advertising.',
				`Your rights: you can review ${child}'s information, delete the login, or revoke consent at any time from the Family page, ` +
					`and we will stop collecting from ${child}. Full details: ${privacyUrl}`,
				'This link works for 7 days.'
			],
			{ label: `I consent: create ${child}'s login`, url },
			`If you didn't ask for this, ignore this email and no login will be created.`
		)
	};
}

/** The "plus" in email-plus: a delayed confirmation the parent can act on. */
export function consentConfirmed(to: string, guardian: string, child: string, revokeUrl: string): Email {
	return {
		to,
		subject: `You gave consent for ${child}'s Somos Sports login`,
		...layout(
			[
				`Hi ${guardian.split(' ')[0]},`,
				`This confirms that consent was given for ${child} to have a restricted Somos Sports login.`,
				`If you didn't do this, or you change your mind, revoke consent and the login is deleted straight away.`
			],
			{ label: 'Revoke consent', url: revokeUrl }
		)
	};
}

export function shareLinkEmail(to: string, recipient: string, player: string, url: string, note: string | null): Email {
	return {
		to,
		subject: `${player}'s player profile`,
		...layout(
			[`Hi ${recipient},`, `${player}'s family shared their player profile with you on Somos Sports: school, graduation, stats and highlights.`, ...(note ? [note] : [])],
			{ label: `View ${player}'s profile`, url },
			'The link is just for you and stops working after 90 days.'
		)
	};
}

export function rosterEmail(to: string, team: string, event: string, coach: string, note: string | null, pdf: { filename: string; content: Buffer }, replyTo: string | null): Email {
	return {
		to,
		subject: `${team} roster for ${event}`,
		attachments: [pdf],
		replyTo: replyTo ?? undefined,
		...layout([`Hello,`, `Attached is the ${team} roster for ${event}, with jersey numbers for the scorer's table.`, ...(note ? [note] : []), `— ${coach}`])
	};
}
