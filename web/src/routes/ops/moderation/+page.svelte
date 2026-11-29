<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago, dateTime } from '#lib/format.ts';

	/** Reports about people, teams, organizations, posts, clips, events and messages. Child safety and fraud first. */
	type Item = {
		id: string; source: 'report' | 'message'; status: string; targetKind: string; targetId: string; targetLabel: string; category: string; reason: string;
		reporterId: string | null; reporterName: string | null; reporterFiled: number; subjectId: string | null; subjectName: string | null;
		priorAgainstSubject: number; priorAgainstTarget: number; subjectSuspendedUntil: string | null; subjectBanned: boolean;
		context: { id: string; sender: string | null; body: string; at: string; reported: boolean }[] | null; where: string | null; createdAt: string; resolution: string | null; liveNow?: boolean;
	};
	let items = $state<Item[]>([]);
	let status = $state<'open' | 'closed'>('open');
	let error = $state('');
	let note = $state<Record<string, string>>({});
	let busy = $state('');
	let loaded = $state(false);

	async function load() {
		error = '';
		try {
			items = await api.get<Item[]>(`/ops/moderation${status === 'closed' ? '?status=closed' : ''}`);
			loaded = true;
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(load);

	async function close(it: Item, outcome: 'actioned' | 'dismissed') {
		busy = it.id;
		try {
			await api.post(`/ops/moderation/${it.id}`, { outcome, note: note[it.id] ?? '' });
			items = items.filter((x) => x.id !== it.id);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = '';
		}
	}

	async function remove(it: Item) {
		const kind = it.targetKind;
		if (!confirm(`Take this ${kind} down? ${kind === 'message' ? 'It shows as removed in the chat.' : 'It’s deleted.'}`)) return;
		busy = it.id;
		try {
			await api.post('/ops/moderation/remove', { kind, id: it.targetId, reportId: it.id });
			await api.post(`/ops/moderation/${it.id}`, { outcome: 'actioned', note: note[it.id] || `${kind} removed` });
			items = items.filter((x) => x.id !== it.id);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = '';
		}
	}

	async function endStream(it: Item, discard: boolean) {
		const reason = note[it.id]?.trim();
		if (!reason) {
			error = 'Write why in the note first: the person streaming and the coaches will see it.';
			return;
		}
		if (!confirm(discard ? 'End this stream now and throw its recording away?' : 'End this stream now? The recording is kept.')) return;
		busy = it.id;
		error = '';
		try {
			await api.post(`/ops/streams/${it.targetId}/end`, { reason, discard });
			await api.post(`/ops/moderation/${it.id}`, { outcome: 'actioned', note: `Stream ended${discard ? ', recording discarded' : ''}: ${reason}` });
			items = items.filter((x) => x.id !== it.id);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = '';
		}
	}

	const targetHref = (it: Item) =>
		it.targetKind === 'stream' ? '/ops/streams' :
		it.targetKind === 'user' ? `/ops/accounts/${it.targetId}` : it.targetKind === 'team' || it.targetKind === 'org' ? `/ops/orgs/${it.targetKind}/${it.targetId}` : null;
	const urgent = (c: string) => c === 'child_safety' || c === 'fraud';
</script>

<svelte:head><title>Moderation · Somos Sports staff</title></svelte:head>

<div class="page-head">
	<div><span class="small muted">Somos Sports staff</span><h1>Moderation</h1></div>
	<div class="segmented" style="min-width:240px">
		<button class:on={status === 'open'} onclick={() => ((status = 'open'), load())}>Open</button>
		<button class:on={status === 'closed'} onclick={() => ((status = 'closed'), load())}>Handled</button>
	</div>
</div>
<p class="small muted">The person reported never learns who reported them. Message reports are also reviewed by the team’s staff; you see all of them. To warn, suspend or ban, open the person.</p>
{#if error}<div class="error-box">{error}</div>{/if}

{#each items as it (it.id)}
	<section class="card pad stack" style={urgent(it.category) ? 'border-color: var(--danger)' : ''}>
		<div class="row wrap">
			<span class="badge" class:danger={urgent(it.category)}>{it.category.replace('_', ' ')}</span>
			<span class="badge">{it.targetKind.replace('_', ' ')}</span>
			{#if targetHref(it)}<a class="bold grow" href={targetHref(it)}>{it.targetLabel}</a>{:else}<span class="bold grow">{it.targetLabel}</span>{/if}
			<span class="small muted" title={dateTime(it.createdAt)}>{ago(it.createdAt)}</span>
		</div>
		<p>“{it.reason}”</p>
		<div class="small muted row wrap">
			<span>Reported by {#if it.reporterId}<a href="/ops/accounts/{it.reporterId}">{it.reporterName}</a>{:else}a deleted account{/if} ({it.reporterFiled} report{it.reporterFiled === 1 ? '' : 's'} filed in all)</span>
			{#if it.subjectId}
				<span>· About <a href="/ops/accounts/{it.subjectId}">{it.subjectName}</a>: {it.priorAgainstSubject} other report{it.priorAgainstSubject === 1 ? '' : 's'}</span>
				{#if it.subjectBanned}<span class="badge danger">banned</span>{:else if it.subjectSuspendedUntil}<span class="badge danger">suspended</span>{/if}
			{/if}
			{#if it.priorAgainstTarget}<span>· {it.priorAgainstTarget} other report{it.priorAgainstTarget === 1 ? '' : 's'} on this</span>{/if}
		</div>
		{#if it.context}
			<div class="card pad stack" style="background: var(--surface-2)">
				<span class="small muted">{it.where}</span>
				{#each it.context as m (m.id)}
					<div class="small" style={m.reported ? 'font-weight:600; color: var(--danger)' : ''}><span class="muted">{m.sender ?? 'deleted account'}:</span> {m.body} <span class="tiny faint">{ago(m.at)}</span></div>
				{/each}
			</div>
		{/if}
		{#if status === 'open'}
			<div class="row wrap">
				<input placeholder="Note on what you did (kept for staff)" bind:value={note[it.id]} style="max-width:380px" />
				{#if it.targetKind === 'stream' && it.liveNow}
					<span class="badge danger">live now</span>
					<button class="small danger" disabled={busy === it.id} onclick={() => endStream(it, false)}>End stream</button>
					<button class="small danger" disabled={busy === it.id} onclick={() => endStream(it, true)}>End and discard recording</button>
				{/if}
				{#if ['message', 'post', 'clip'].includes(it.targetKind)}<button class="small danger" disabled={busy === it.id} onclick={() => remove(it)}>Remove {it.targetKind}</button>{/if}
				{#if it.subjectId}<a class="btn small" href="/ops/accounts/{it.subjectId}">Warn, suspend or ban…</a>{/if}
				<button class="small" disabled={busy === it.id} onclick={() => close(it, 'actioned')}>Mark handled</button>
				<button class="small ghost" disabled={busy === it.id} onclick={() => close(it, 'dismissed')}>Dismiss</button>
			</div>
		{:else if it.resolution}
			<p class="small muted">Outcome: {it.resolution}</p>
		{/if}
	</section>
{:else}
	{#if loaded}<div class="empty">{status === 'open' ? 'Nothing to review.' : 'Nothing handled yet.'}</div>{/if}
{/each}
