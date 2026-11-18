<script lang="ts">
	// DRAFT: have a lawyer review before launch. Replace every [bracketed] item.
	const updated = 'November 18, 2026';
</script>

<svelte:head><title>Terms of service · TeamLedger</title></svelte:head>

<article class="legal">
	<p class="draft">Draft for legal review. Not yet in effect.</p>
	<h1>Terms of service</h1>
	<p class="muted">Last updated {updated}</p>

	<p>These terms are an agreement between you and [Company legal name] (“we”) for your use of TeamLedger. By creating an account you agree to them and to our <a href="/privacy">privacy policy</a>.</p>

	<h2>Accounts</h2>
	<ul>
		<li>You must be 18 or older to create a parent, guardian, coach or club account.</li>
		<li>A player under 18 may only use TeamLedger through a login their parent or guardian creates. A player under 13 needs the parent's verified consent first.</li>
		<li>Keep your password private. You're responsible for activity on your account and on the player logins you create.</li>
	</ul>

	<h2>Acceptable use</h2>
	<p>Don't harass anyone, post unlawful or sexual content, impersonate others, try to contact a minor outside the protections TeamLedger provides, or try to break, overload or get around the service's security. We may suspend accounts that do.</p>

	<h2>Your content</h2>
	<p>You own what you post (schedules, messages, profiles). You give us permission to store and display it to the people it's shared with, only to run the service.</p>

	<h2>Clubs and teams</h2>
	<p>Coaches and club staff are responsible for the accuracy of their schedules and for the people they invite. TeamLedger isn't responsible for events, transport arranged through ride sharing, or conduct at activities.</p>

	<h2>Availability and changes</h2>
	<p>We work to keep TeamLedger available but can't promise it will be uninterrupted. We may change or discontinue features, and will give notice of significant changes.</p>

	<h2>Ending your account</h2>
	<p>You can delete your account at any time in Settings. We may close accounts that break these terms.</p>

	<h2>Disclaimers and liability</h2>
	<p>[Standard warranty disclaimer and limitation of liability, governing law ([State]) and dispute resolution, to be provided by counsel.]</p>

	<h2>Contact</h2>
	<p>[support@yourdomain.com] · [postal address]</p>
</article>

<style>
	.legal { max-width: 720px; margin: 0 auto; padding: 32px 16px 80px; line-height: 1.6; }
	.legal h2 { margin-top: 28px; }
	.legal ul { padding-left: 20px; display: grid; gap: 6px; }
	.draft { background: var(--warn-soft, #fef3c7); color: var(--warn, #92400e); padding: 8px 12px; border-radius: 8px; font-weight: 600; }
</style>
