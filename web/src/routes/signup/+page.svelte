<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	const invite = page.url.searchParams.get('invite') ?? '';
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let householdName = $state('');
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
			await api.post('/auth/signup', { name, email, password, householdName: householdName || undefined, inviteCode: invite || undefined });
			const next = preview && preview.kind === 'team_family' ? `/join/${invite}` : preview?.kind === 'household' ? '/family' : '/family?welcome=1';
			await goto(next, { refreshAll: true });
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{tr("Create account · TeamLedger")}</title></svelte:head>

<AuthFrame title={tr("Create your account")} subtitle="Each parent and guardian gets their own login. Add your kids next.">
	<form class="stack" onsubmit={submit}>
		{#if preview}
			<div class="badge brand" style="padding:8px 12px; font-size:.85rem">
				{preview.kind === 'household' ? `Joining the ${preview.name} household` : preview.kind === 'team_staff' ? `Joining ${preview.name} as staff` : `Invited to ${preview.name}`}
			</div>
		{/if}
		{#if error}<div class="error-box">{error}</div>{/if}
		<label class="field">{tr("Your name")} <input bind:value={name} autocomplete="name" required /></label>
		<label class="field">{tr("Email")} <input type="email" bind:value={email} autocomplete="email" required /></label>
		<label class="field">{tr("Password")} <input type="password" bind:value={password} minlength="8" maxlength="200" autocomplete="new-password" required /></label>
		{#if preview?.kind !== 'household'}
			<label class="field">{tr("Household name")} <input bind:value={householdName} placeholder={tr("e.g. Rivera family")} /></label>
		{/if}
		<p class="small muted">{tr("By creating an account you confirm you're 18 or older and agree to the")} <a href="/terms" target="_blank">{tr("terms")}</a> {tr("and")} <a href="/privacy" target="_blank">{tr("privacy policy")}</a>{tr(". We'll email you a link to confirm your address.")}</p>
		<button class="primary" disabled={busy}>{busy ? tr("Creating…") : tr("Create account")}</button>
		<p class="small muted">{tr("Already have an account?")} <a href="/login{page.url.search}">{tr("Sign in")}</a></p>
	</form>
</AuthFrame>
