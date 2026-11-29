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

import { run, now } from './db.ts';
import { t } from './locale.ts';

/** Every email is logged (to whom, the subject, whether it went), so staff can answer "I never got it". */
function logEmail(email: Email, status: 'sent' | 'failed' | 'logged', error?: string) {
	return run('INSERT INTO email_log (to_email, subject, status, error, created_at) VALUES (?, ?, ?, ?, ?)', email.to.slice(0, 254), email.subject.slice(0, 300), status, error?.slice(0, 500) ?? null, now()).catch(
		(err) => console.error('[email] could not log', err)
	);
}

export async function sendEmail(email: Email) {
	try {
		await deliver(email);
	} catch (err) {
		await logEmail(email, 'failed', err instanceof Error ? err.message : String(err));
		throw err;
	}
	await logEmail(email, process.env.RESEND_API_KEY ? 'sent' : 'logged');
}

async function deliver(email: Email) {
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
<p style="margin:0;font-size:12px;color:#78716c;word-break:break-all">${esc(t('Or open this link:'))} ${esc(button.url)}</p>` : ''}
</div>
${footer ? `<p style="font-size:12px;color:#78716c;line-height:1.5;margin-top:20px">${esc(footer)}</p>` : ''}
</div></body></html>`;
	return { text, html };
}

// Account emails are written through the catalog, in the locale they're rendered under:
// callers wrap them in withLocale(the recipient's language), and sign-up uses the request's.
const ignore = () => t("If you didn't ask for this, you can ignore this email.");
const hi = (name: string) => t('Hi {0},', [name.split(' ')[0]]);

export function verifyEmail(to: string, name: string, url: string): Email {
	return {
		to,
		subject: t('Confirm your email for Somos Sports'),
		...layout([hi(name), t('Please confirm this is your email address. The link works for 3 days.')], { label: t('Confirm email'), url }, ignore())
	};
}

export function resetPassword(to: string, name: string, url: string): Email {
	return {
		to,
		subject: t('Reset your Somos Sports password'),
		...layout(
			[hi(name), t('Someone asked to reset the password for this account. The link works for 1 hour and can be used once.')],
			{ label: t('Choose a new password'), url },
			`${ignore()} ${t("Your password won't change.")}`
		)
	};
}

export function passwordChanged(to: string, name: string, supportUrl: string): Email {
	return {
		to,
		subject: t('Your Somos Sports password was changed'),
		...layout([
			hi(name),
			t('The password for your Somos Sports account was just changed, and every device was signed out.'),
			t("If this wasn't you, reset your password now at {0} and contact us.", [supportUrl])
		])
	};
}

/**
 * Direct notice to a parent (COPPA, 16 CFR 312.4(c)): what we collect from the
 * child, why, that it isn't disclosed, and how to review, delete or revoke.
 */
export function consentRequest(to: string, guardian: string, child: string, childEmail: string, url: string, privacyUrl: string): Email {
	return {
		to,
		subject: t("Your consent is needed for {0}'s Somos Sports login", [child]),
		...layout(
			[
				hi(guardian),
				t('You asked to create a Somos Sports login for {0}, who is under 13. US law (COPPA) requires your verified consent first.', [child]),
				t("What we collect from {0}: the email address {1} and a password, used only so {0} can sign in. Everything else on {0}'s profile (name, birthday, teams) is information you entered.", [child, childEmail]),
				t("What {0} can do: see the family schedule and their teams. {0} cannot send or receive messages, cannot RSVP, and has no public profile. We do not show {0}'s information to anyone outside their teams, and we never sell it or use it for advertising.", [child]),
				t("Your rights: you can review {0}'s information, delete the login, or revoke consent at any time from the Family page, and we will stop collecting from {0}. Full details: {1}", [child, privacyUrl]),
				t('This link works for 7 days.')
			],
			{ label: t("I consent: create {0}'s login", [child]), url },
			t("If you didn't ask for this, ignore this email and no login will be created.")
		)
	};
}

/** The "plus" in email-plus: a delayed confirmation the parent can act on. */
export function consentConfirmed(to: string, guardian: string, child: string, revokeUrl: string): Email {
	return {
		to,
		subject: t("You gave consent for {0}'s Somos Sports login", [child]),
		...layout(
			[
				hi(guardian),
				t('This confirms that consent was given for {0} to have a restricted Somos Sports login.', [child]),
				t("If you didn't do this, or you change your mind, revoke consent and the login is deleted straight away.")
			],
			{ label: t('Revoke consent'), url: revokeUrl }
		)
	};
}

/** The daily "Needs you" reminder for someone without the app on a phone. */
export function needsReminderEmail(to: string, name: string, items: { title: string; detail: string; url: string }[], todayUrl: string, settingsUrl: string): Email {
	return {
		to,
		subject: items.length === 1 ? t('Still waiting on you: {0}', [items[0].title]) : t('{0} things are waiting on you', [String(items.length)]),
		...layout(
			[hi(name), t('These have been waiting in Somos Sports since yesterday:'), items.map((i) => `• ${i.title}: ${i.detail}\n  ${i.url}`).join('\n')],
			{ label: t('Open Needs you'), url: todayUrl },
			t('You get this once a day at most. Turn off reminders in Settings: {0}', [settingsUrl])
		)
	};
}

export function shareLinkEmail(to: string, recipient: string, player: string, url: string, note: string | null): Email {
	return {
		to,
		subject: t("{0}'s player profile", [player]),
		...layout(
			[t('Hi {0},', [recipient]), t("{0}'s family shared their player profile with you on Somos Sports: school, graduation, stats and highlights.", [player]), ...(note ? [note] : [])],
			{ label: t("View {0}'s profile", [player]), url },
			t('The link is just for you and stops working after 90 days.')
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
