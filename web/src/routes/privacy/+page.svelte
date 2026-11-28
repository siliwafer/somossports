<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	// DRAFT: have a lawyer review before launch. Replace every [bracketed] item.
	const updated = tr("November 18, 2026");
</script>

<svelte:head><title>{tr("Privacy policy · Somos Sports")}</title></svelte:head>

<article class="legal">
	<p class="draft">{tr("Draft for legal review. Not yet in effect.")}</p>
	<h1>{tr("Privacy policy")}</h1>
	<p class="muted">{tr("Last updated {0}", [updated])}</p>

	<p>{tr("Somos Sports is operated by [Company legal name], [postal address] (“we”). This policy explains what we collect when families, players, coaches and clubs use Somos Sports, why, and the choices you have. Contact us at [privacy@yourdomain.com].")}</p>

	<h2>{tr("What we collect")}</h2>
	<ul>
		<li><strong>{tr("Account details:")}</strong> {tr("name, email address, password (stored only as a one-way hash) and, optionally, a phone number.")}</li>
		<li><strong>{tr("Household and player profiles")}</strong> {tr("that a parent or guardian enters: first and last name, birthday, calendar colour, and the teams each player belongs to.")}</li>
		<li><strong>{tr("Team activity:")}</strong> {tr("schedules, RSVPs, attendance, ride offers, chat messages, and calendar links you create.")}</li>
		<li><strong>{tr("Device information:")}</strong> {tr("push notification tokens, and basic technical logs (IP address, browser or app version) used for security and to keep the service running.")}</li>
	</ul>
	<p>{tr("We don't use advertising trackers, sell personal information, or share it for targeted advertising.")}</p>

	<h2>{tr("How we use it")}</h2>
	<p>{tr("To run the service: show schedules, send notifications and emails you've asked for, keep calendar feeds up to date, prevent abuse (for example by limiting repeated sign-in attempts), and answer support requests.")}</p>

	<h2>{tr("Who can see what")}</h2>
	<ul>
		<li>{tr("Coaches and team managers see their roster's names, ages, RSVPs and attendance.")}</li>
		<li>{tr("Other families on a team see first names and last initials, and RSVPs.")}</li>
		<li>{tr("Guardians see their own household's players, and a teen's recent RSVPs and messages.")}</li>
		<li>{tr("No adult can privately message a player under 18: the player's parents or guardians are automatically added to any such conversation.")}</li>
	</ul>
	<p>{tr("We use service providers to host data ([hosting provider, e.g. Railway]), send email ([e.g. Resend]) and deliver push notifications (Apple and Google). They process data only on our instructions.")}</p>

	<h2 id="children">{tr("Children's privacy (under 13)")}</h2>
	<p>{tr("Somos Sports is used by families with children. A child under 13 doesn't need an account: a parent manages their profile. A parent may choose to give a child under 13 a restricted login, and only after giving verified consent by email, as the US Children's Online Privacy Protection Act (COPPA) requires.")}</p>
	<ul>
		<li><strong>{tr("What we collect from the child:")}</strong> {tr("only an email address and password, to let them sign in. Everything else on the child's profile is entered by the parent.")}</li>
		<li><strong>{tr("What the child can do:")}</strong> {tr("view the family schedule and their teams. Children under 13 cannot send or receive messages, cannot RSVP, and have no public profile.")}</li>
		<li><strong>{tr("Disclosure:")}</strong> {tr("we don't disclose a child's information to third parties except the service providers above, and never sell it or use it for advertising.")}</li>
		<li><strong>{tr("Parents' rights:")}</strong> {tr("you can review your child's information, have it deleted, and revoke consent at any time, from the Family page or by contacting us. Revoking consent deletes the child's login straight away.")}</li>
	</ul>

	<h2>{tr("How long we keep data")}</h2>
	<p>{tr("We keep account data while the account exists. Deleting an account removes it permanently; if you are the last guardian in a household, your children's profiles are deleted too. Messages you posted in team chats stay, without your name. Expired sign-in sessions and one-time links are deleted automatically, and backups roll off within [30] days.")}</p>

	<h2>{tr("Your choices and rights")}</h2>
	<ul>
		<li><strong>{tr("Download your data:")}</strong> {tr("Settings → Your data → Download.")}</li>
		<li><strong>{tr("Delete your account:")}</strong> {tr("Settings → Your data → Delete account, in the app or on the web.")}</li>
		<li><strong>{tr("Correct information:")}</strong> {tr("edit your profile or your players at any time.")}</li>
		<li>{tr("Depending on where you live (for example California or the EU/UK), you may have further rights. Contact [privacy@yourdomain.com] and we'll respond within the time the law requires.")}</li>
	</ul>

	<h2>{tr("Security")}</h2>
	<p>{tr("Data is encrypted in transit (HTTPS). Passwords are hashed. Sign-in attempts are rate-limited, and changing your password signs out every other device. No system is perfectly secure; if we learn of a breach affecting you, we'll tell you as the law requires.")}</p>

	<h2>{tr("Changes")}</h2>
	<p>{tr("We'll post changes here and, for significant ones, tell you by email or in the app before they take effect.")}</p>
</article>

<style>
	.legal { max-width: 720px; margin: 0 auto; padding: 32px 16px 80px; line-height: 1.6; }
	.legal h2 { margin-top: 28px; }
	.legal ul { padding-left: 20px; display: grid; gap: 6px; }
	.draft { background: var(--warn-soft, #fef3c7); color: var(--warn, #92400e); padding: 8px 12px; border-radius: 8px; font-weight: 600; }
</style>
