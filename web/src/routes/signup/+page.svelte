<script lang="ts">
	import Seo from '#lib/components/Seo.svelte';
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	const invite = page.url.searchParams.get('invite') ?? '';
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let error = $state('');
	let busy = $state(false);
	let preview = $state<{ kind: string; name: string } | null>(null);

	$effect(() => {
		if (invite) api.get<{ kind: string; name: string }>(`/invites/${invite}`).then((p) => (preview = p)).catch(() => {});
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await api.post('/auth/signup', { name, email, password, inviteCode: invite || undefined });
			// New accounts pick what they do here next (parent, player, coach, ref, organizer), then get a setup checklist.
			const next = preview && preview.kind === 'team_family' ? `/join/${invite}` : '/welcome';
			await goto(next, { refreshAll: true });
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
</script>

<Seo title={tr("Create account · Somos Sports")} description={tr("Create your free Somos Sports account: one login for schedules, team chat, live scores, leagues, payments and tickets, as a parent, player, coach, ref or organizer.")} />

{#if !page.data.signupsOpen}
<AuthFrame title={tr("Sign-ups open soon")} subtitle={tr("We're not taking new accounts yet. If you already have one, sign in.")}>
	<div class="stack">
		<a class="btn btn-primary" href="/login{page.url.search}">{tr("Sign in")}</a>
	</div>
</AuthFrame>
{:else}
<AuthFrame title={tr("Create your account")} subtitle={tr("One login for everything you do in sports. Next, tell us your role: parent, player, coach, ref or league organizer.")}>
	<form class="stack" onsubmit={submit}>
		{#if preview}
			<div class="badge brand" style="padding:8px 12px; font-size:.85rem">
				{preview.kind === 'family_link' ? tr("Your kids on {0} are added once you confirm your email", [preview.name]) : preview.kind === 'household' ? tr("Joining the {0} household", [preview.name]) : preview.kind === 'team_staff' ? tr("Joining {0} as staff", [preview.name]) : tr("Invited to {0}", [preview.name])}
			</div>
		{/if}
		{#if error}<div class="error-box">{error}</div>{/if}
		<label class="field">{tr("Your name")} <input bind:value={name} autocomplete="name" required /></label>
		<label class="field">{tr("Email")} <input type="email" bind:value={email} autocomplete="email" required /></label>
		<label class="field">{tr("Password")} <input type="password" bind:value={password} minlength="8" maxlength="200" autocomplete="new-password" required /></label>
		<p class="small muted">{tr("By creating an account you confirm you're 18 or older and agree to the")} <a href="/terms" target="_blank">{tr("terms")}</a> {tr("and")} <a href="/privacy" target="_blank">{tr("privacy policy")}</a>{tr(". We'll email you a link to confirm your address.")}</p>
		<button class="primary" disabled={busy}>{busy ? tr("Creating…") : tr("Create account")}</button>
		<p class="small muted">{tr("Already have an account?")} <a href="/login{page.url.search}">{tr("Sign in")}</a></p>
	</form>
</AuthFrame>
{/if}
