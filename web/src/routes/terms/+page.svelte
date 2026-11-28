<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	// DRAFT: have a lawyer review before launch. Replace every [bracketed] item.
	const updated = tr("November 18, 2026");
</script>

<svelte:head><title>{tr("Terms of service · Somos Sports")}</title></svelte:head>

<article class="legal">
	<p class="draft">{tr("Draft for legal review. Not yet in effect.")}</p>
	<h1>{tr("Terms of service")}</h1>
	<p class="muted">{tr("Last updated {0}", [updated])}</p>

	<p>{tr("These terms are an agreement between you and [Company legal name] (“we”) for your use of Somos Sports. By creating an account you agree to them and to our")} <a href="/privacy">{tr("privacy policy")}</a>.</p>

	<h2>{tr("Accounts")}</h2>
	<ul>
		<li>{tr("You must be 18 or older to create a parent, guardian, coach or club account.")}</li>
		<li>{tr("A player under 18 may only use Somos Sports through a login their parent or guardian creates. A player under 13 needs the parent's verified consent first.")}</li>
		<li>{tr("Keep your password private. You're responsible for activity on your account and on the player logins you create.")}</li>
	</ul>

	<h2>{tr("Acceptable use")}</h2>
	<p>{tr("Don't harass anyone, post unlawful or sexual content, impersonate others, try to contact a minor outside the protections Somos Sports provides, or try to break, overload or get around the service's security. We may suspend accounts that do.")}</p>

	<h2>{tr("Your content")}</h2>
	<p>{tr("You own what you post (schedules, messages, profiles). You give us permission to store and display it to the people it's shared with, only to run the service.")}</p>

	<h2>{tr("Clubs and teams")}</h2>
	<p>{tr("Coaches and club staff are responsible for the accuracy of their schedules and for the people they invite. Somos Sports isn't responsible for events, transport arranged through ride sharing, or conduct at activities.")}</p>

	<h2>{tr("Availability and changes")}</h2>
	<p>{tr("We work to keep Somos Sports available but can't promise it will be uninterrupted. We may change or discontinue features, and will give notice of significant changes.")}</p>

	<h2>{tr("Ending your account")}</h2>
	<p>{tr("You can delete your account at any time in Settings. We may close accounts that break these terms.")}</p>

	<h2>{tr("Disclaimers and liability")}</h2>
	<p>{tr("[Standard warranty disclaimer and limitation of liability, governing law ([State]) and dispute resolution, to be provided by counsel.]")}</p>

	<h2>{tr("Contact")}</h2>
	<p>{tr("[support@yourdomain.com] · [postal address]")}</p>
</article>

<style>
	.legal { max-width: 720px; margin: 0 auto; padding: 32px 16px 80px; line-height: 1.6; }
	.legal h2 { margin-top: 28px; }
	.legal ul { padding-left: 20px; display: grid; gap: 6px; }
	.draft { background: var(--warn-soft, #fef3c7); color: var(--warn, #92400e); padding: 8px 12px; border-radius: 8px; font-weight: 600; }
</style>
