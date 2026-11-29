<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago, dateTime } from '#lib/format.ts';
	import VideoPlayer from '#lib/components/VideoPlayer.svelte';

	/** Every game being streamed right now, to watch and end if needed; and what ended in the last day. */
	type S = { id: string; status: string; title: string | null; eventId: string; eventTitle: string; teamId: string; teamName: string; startedById: string | null; startedByName: string | null; provider: string; startedAt: string; endedAt: string | null; error: string | null; playbackUrl: string | null };
	let live = $state<S[]>([]);
	let recent = $state<S[]>([]);
	let loaded = $state(false);
	let error = $state('');
	let note = $state('');
	let watching = $state<string | null>(null);
	let ending = $state<{ id: string; reason: string; discard: boolean } | null>(null);
	let busy = $state(false);

	async function load() {
		try {
			({ live, recent } = await api.get<{ live: S[]; recent: S[] }>('/ops/streams'));
			loaded = true;
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(() => {
		load();
		// Streams start and stop on their own: keep the list current.
		const t = setInterval(load, 15000);
		return () => clearInterval(t);
	});

	async function end(e: SubmitEvent) {
		e.preventDefault();
		if (!ending) return;
		busy = true;
		error = '';
		try {
			await api.post(`/ops/streams/${ending.id}/end`, { reason: ending.reason, discard: ending.discard });
			note = ending.discard ? 'Stream ended and its recording thrown away.' : 'Stream ended. The recording is processed as usual.';
			if (watching === ending.id) watching = null;
			ending = null;
			await load();
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
	const minutes = (from: string) => Math.max(1, Math.round((Date.now() - Date.parse(from)) / 60000));
</script>

<svelte:head><title>Livestreams · Somos Sports staff</title></svelte:head>

<div class="page-head"><div><span class="small muted">Somos Sports staff</span><h1>Livestreams</h1></div></div>
<p class="small muted">Watch any game being streamed and end it if needed. The person streaming and the team’s coaches are told it was ended by Somos Sports, with your reason. Streams also end on their own two hours after the game.</p>
{#if error}<div class="error-box">{error}</div>{/if}
{#if note}<div class="ok-box">{note}</div>{/if}

<section class="card">
	<div class="pad"><h3>Live now ({live.length})</h3></div>
	<div class="tablewrap"><table>
		<thead><tr><th>Team</th><th>Game</th><th>Streaming</th><th>For</th><th></th></tr></thead>
		<tbody>
			{#each live as s (s.id)}
				<tr>
					<td><a href="/ops/orgs/team/{s.teamId}">{s.teamName}</a></td>
					<td>{s.title ?? s.eventTitle}<div class="tiny faint">{s.provider} · {s.id}</div></td>
					<td>{#if s.startedById}<a href="/ops/accounts/{s.startedById}">{s.startedByName}</a>{:else}<span class="muted">deleted account</span>{/if}</td>
					<td class="small" title={dateTime(s.startedAt)}>{minutes(s.startedAt)} min</td>
					<td class="r" style="white-space:nowrap">
						{#if s.playbackUrl}<button class="small" onclick={() => (watching = watching === s.id ? null : s.id)}>{watching === s.id ? 'Hide' : 'Watch'}</button>{/if}
						<button class="small danger" onclick={() => (ending = { id: s.id, reason: '', discard: false })}>End stream</button>
					</td>
				</tr>
				{#if watching === s.id && s.playbackUrl}
					<tr><td colspan="5"><div style="max-width:640px"><VideoPlayer src={s.playbackUrl} live autoplay /></div></td></tr>
				{/if}
				{#if ending?.id === s.id}
					<tr><td colspan="5">
						<form class="stack" onsubmit={end}>
							<label class="field">Why (the person streaming and the coaches will see this) <input bind:value={ending.reason} required maxlength="500" /></label>
							<label class="row small"><input type="checkbox" bind:checked={ending.discard} /> Throw the recording away too (nothing from this stream is kept as game video)</label>
							<div class="row"><button class="primary small danger" disabled={busy}>End stream now</button><button type="button" class="small ghost" onclick={() => (ending = null)}>Cancel</button></div>
						</form>
					</td></tr>
				{/if}
			{:else}
				<tr><td colspan="5" class="muted">{loaded ? 'Nobody is streaming right now.' : 'Loading…'}</td></tr>
			{/each}
		</tbody>
	</table></div>
</section>

<section class="card">
	<div class="pad"><h3>Ended in the last day</h3></div>
	<div class="tablewrap"><table>
		<tbody>
			{#each recent as s (s.id)}
				<tr>
					<td><a href="/ops/orgs/team/{s.teamId}">{s.teamName}</a></td>
					<td>{s.title ?? s.eventTitle}</td>
					<td class="small">{#if s.startedById}<a href="/ops/accounts/{s.startedById}">{s.startedByName}</a>{/if}</td>
					<td class="small muted">{s.endedAt ? ago(s.endedAt) : ''}</td>
					<td><span class="badge" class:danger={s.status === 'failed'}>{s.status}</span>{#if s.error}<div class="tiny muted">{s.error}</div>{/if}</td>
				</tr>
			{:else}
				<tr><td class="muted">None.</td></tr>
			{/each}
		</tbody>
	</table></div>
</section>
