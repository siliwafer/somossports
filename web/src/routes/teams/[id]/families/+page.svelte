<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import type { FamilyLink } from '#lib/types.ts';

	/**
	 * Families a roster import brought in, and whether each has linked a parent's account.
	 * Coaches fix an email, send or resend the invite, or copy the link to send it themselves.
	 */
	const teamId = page.params.id!;
	let teamName = $state('');
	let links = $state<FamilyLink[]>([]);
	let loaded = $state(false);
	let error = $state('');
	let notice = $state('');
	let editing = $state<string | null>(null);
	let draftName = $state('');
	let draftEmail = $state('');
	let busy = $state<string | null>(null);
	let copied = $state<string | null>(null);

	onMount(load);
	async function load() {
		try {
			const r = await api.get<{ teamName: string; links: FamilyLink[] }>(`/teams/${teamId}/families`);
			teamName = r.teamName;
			links = r.links;
		} catch (e) {
			error = errorText(e);
		}
		loaded = true;
	}

	const replace = (l: FamilyLink) => (links = links.map((x) => (x.id === l.id ? l : x)));
	const unsent = $derived(links.filter((l) => l.status === 'unsent' && l.guardianEmail).length);
	const linked = $derived(links.filter((l) => l.status === 'linked').length);

	async function send(l: FamilyLink) {
		busy = l.id;
		error = notice = '';
		try {
			replace(await api.post<FamilyLink>(`/families/${l.id}/send`, {}));
			notice = tr('Sent to {0}', [l.guardianEmail ?? '']);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = null;
		}
	}

	async function sendAll() {
		busy = 'all';
		error = notice = '';
		try {
			const r = await api.post<{ sent: number; links: FamilyLink[] }>(`/teams/${teamId}/families/send`, {});
			links = r.links;
			notice = r.sent === 1 ? tr('Emailed 1 family') : tr('Emailed {0} families', [r.sent]);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = null;
		}
	}

	function edit(l: FamilyLink) {
		editing = l.id;
		draftName = l.guardianName ?? '';
		draftEmail = l.guardianEmail ?? '';
	}

	async function save(l: FamilyLink, andSend: boolean) {
		busy = l.id;
		error = notice = '';
		try {
			const updated = await api.patch<FamilyLink>(`/families/${l.id}`, { guardianName: draftName, guardianEmail: draftEmail });
			replace(updated);
			editing = null;
			if (andSend && updated.guardianEmail && updated.status === 'unsent') await send(updated);
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = null;
		}
	}

	async function copy(l: FamilyLink) {
		try {
			await navigator.clipboard.writeText(l.url);
			copied = l.id;
			setTimeout(() => (copied = copied === l.id ? null : copied), 2000);
		} catch {
			prompt(tr('Copy this link'), l.url);
		}
	}

	const kids = (l: FamilyLink) => l.players.map((p) => `${p.firstName} ${p.lastName}`.trim()).join(', ');
	const statusText = (l: FamilyLink) =>
		l.status === 'linked'
			? tr('Linked to {0}', [l.linkedName ?? tr('an account')])
			: l.status === 'invited'
				? tr('Invited {0}', [l.sentAt ? ago(l.sentAt) : ''])
				: l.status === 'declined'
					? tr('Said these aren’t their kids')
					: l.guardianEmail
						? tr('Not invited yet')
						: tr('No email');
</script>

<svelte:head><title>{tr("Families · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:860px">
	<div class="page-head">
		<div>
			<a class="small muted" href="/teams/{teamId}">‹ {teamName || tr("Team")}</a>
			<h1>{tr("Imported families")}</h1>
			<p class="muted">{tr("Imported players are on the team already. Each family gets a link: new parents sign up with it and their kids are waiting; parents who already use Somos Sports confirm which kids are theirs.")}</p>
		</div>
		{#if unsent}<button class="primary" disabled={busy === 'all'} onclick={sendAll}>{busy === 'all' ? tr("Sending…") : unsent === 1 ? tr("Invite 1 family") : tr("Invite {0} families", [unsent])}</button>{/if}
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if notice}<div class="ok-box">{notice}</div>{/if}

	{#if loaded && !links.length}
		<div class="card pad stack">
			<p>{tr("No imported families on this team yet.")}</p>
			<a class="btn small" href="/import">{tr("Bring your data")}</a>
		</div>
	{:else if links.length}
		<p class="small muted">{tr("{0} of {1} linked", [linked, links.length])}</p>
		<div class="stack" style="gap:10px">
			{#each links as l (l.id)}
				<div class="card pad stack" style="gap:8px">
					<div class="row" style="align-items:flex-start">
						<div class="grow">
							<div class="bold">{kids(l)}</div>
							<div class="small muted">{[l.guardianName, l.guardianEmail].filter(Boolean).join(' · ') || tr("No parent or guardian listed")}</div>
						</div>
						<span class="badge {l.status === 'linked' ? 'ok' : l.status === 'invited' ? 'brand' : l.status === 'declined' ? 'warn' : ''}">{statusText(l)}</span>
					</div>
					{#if editing === l.id}
						<form class="stack" style="gap:8px" onsubmit={(e) => { e.preventDefault(); save(l, true); }}>
							<div class="grid-2">
								<label class="field">{tr("Parent or guardian")} <input bind:value={draftName} autocomplete="off" /></label>
								<label class="field">{tr("Email")} <input type="email" bind:value={draftEmail} autocomplete="off" /></label>
							</div>
							<div class="row">
								<button class="primary small" disabled={busy === l.id}>{tr("Save and send")}</button>
								<button type="button" class="small" disabled={busy === l.id} onclick={() => save(l, false)}>{tr("Save")}</button>
								<button type="button" class="small ghost" onclick={() => (editing = null)}>{tr("Cancel")}</button>
							</div>
						</form>
					{:else if l.status !== 'linked'}
						<div class="row" style="flex-wrap:wrap">
							{#if l.guardianEmail}<button class="small" disabled={busy === l.id} onclick={() => send(l)}>{l.status === 'unsent' ? tr("Send invite") : tr("Send again")}</button>{/if}
							<button class="small" onclick={() => edit(l)}>{l.guardianEmail ? tr("Change email") : tr("Add email")}</button>
							<button class="small ghost" onclick={() => copy(l)}>{copied === l.id ? tr("Copied!") : tr("Copy link")}</button>
						</div>
					{/if}
				</div>
			{/each}
		</div>
		<p class="small muted">{tr("Copy a family’s link to send it by text or another app. Anyone with the link can link those kids to their account, so send it only to their family.")}</p>
	{/if}
</div>
