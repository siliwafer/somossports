<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import type { Household } from '#lib/types.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	let { data } = $props();
	const code = page.params.code!;
	let preview = $state<{ kind: string; name: string; sport?: string; season?: string } | null>(null);
	let household = $state<Household | null>(null);
	let chosen = $state<string[]>([]);
	let error = $state('');
	let busy = $state(false);

	$effect(() => {
		api.get<typeof preview>(`/invites/${code}`).then((p) => (preview = p)).catch((e) => (error = errorText(e)));
		if (data.user?.householdId) api.get<Household>('/household').then((h) => (household = h)).catch(() => {});
	});

	async function accept() {
		busy = true;
		error = '';
		try {
			const res = await api.post<{ teamId?: string }>('/invites/accept', { code, playerIds: chosen });
			await goto(res.teamId ? `/teams/${res.teamId}` : '/family', { refreshAll: true });
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<AuthFrame title={preview ? preview.name : tr("Join")} subtitle={preview?.kind === 'household' ? tr("Join this household as a guardian") : preview?.kind === 'team_staff' ? tr("Join as a coach") : preview ? `${preview.sport ?? ''} · ${preview.season ?? ''}` : ''}>
	<div class="stack">
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if !data.user}
			<a class="btn btn-primary" href="/signup?invite={code}">{tr("Create an account to join")}</a>
			<a class="btn" href="/login?next=/join/{code}">{tr("I already have an account")}</a>
		{:else if preview?.kind === 'team_family'}
			<p class="muted small">{tr("Which of your players are on this team?")}</p>
			{#if household?.players.length}
				{#each household.players as p (p.id)}
					<label class="row card pad" style="padding:10px 14px">
						<input type="checkbox" value={p.id} bind:group={chosen} />
						<span class="dot" style="background:{p.color}"></span>
						<span class="grow">{p.firstName} {p.lastName}</span>
						<span class="faint small">{tr("age {0}", [p.age])}</span>
					</label>
				{/each}
			{:else}
				<p class="small">{tr("Add your kids first on the")} <a href="/family">{tr("Family page")}</a>{tr(", then come back to this link.")}</p>
			{/if}
			<button class="primary" disabled={busy || !chosen.length} onclick={accept}>{tr("Join team")}</button>
		{:else if preview}
			<button class="primary" disabled={busy} onclick={accept}>{tr("Accept invite")}</button>
		{/if}
	</div>
</AuthFrame>
