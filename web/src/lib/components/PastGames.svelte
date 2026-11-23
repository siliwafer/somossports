<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { api } from '#lib/client/api.ts';
	import { shortDate } from '#lib/format.ts';
	import Icon from '#lib/components/Icon.svelte';
	import type { PastGame } from '#lib/types.ts';

	/** Team page: games already played, newest first, with the score and result. */
	let { teamId }: { teamId: string } = $props();
	let games = $state<PastGame[]>([]);
	let all = $state(false);
	$effect(() => {
		const id = teamId;
		api.get<PastGame[]>(`/teams/${id}/past-games`).then((g) => (games = g)).catch(() => (games = []));
	});
	const record = $derived(
		['W', 'L', 'T'].map((r) => games.filter((g) => g.result === r).length)
	);
	const shown = $derived(all ? games : games.slice(0, 5));
	const resultLabel = (r: PastGame['result']) => (r === 'W' ? tr("Won") : r === 'L' ? tr("Lost") : r === 'T' ? tr("Tied") : '');
</script>

<section class="card pad stack">
	<div class="row between">
		<h2>{tr("Past games")}</h2>
		{#if record[0] + record[1] + record[2] > 0}<span class="small bold muted">{record[2] ? tr("{0}–{1}–{2}", record) : tr("{0}–{1}", record)}</span>{/if}
	</div>
	<ul class="list">
		{#each shown as g (g.eventId)}
			<li><a href="/events/{g.eventId}" class="row game">
				<span class="res {g.result ?? 'none'}" title={resultLabel(g.result)}>{g.result ? tr(g.result) : '–'}</span>
				<span class="grow"><span class="bold">{g.opponent ? tr("vs {0}", [g.opponent]) : (g.title ?? tr("Game"))}</span><br /><span class="small muted">{shortDate(g.startsAt)}{g.locationName ? ` · ${g.locationName}` : ''}</span></span>
				{#if g.hasVideo}<Icon name="video" size={16} />{/if}
				<span class="score">{g.us !== null && g.them !== null ? `${g.us}–${g.them}` : tr("No score")}</span>
			</a></li>
		{:else}
			<li class="muted small">{tr("No games played yet.")}</li>
		{/each}
	</ul>
	{#if games.length > 5}<button class="small ghost" onclick={() => (all = !all)}>{all ? tr("Show fewer") : tr("Show all {0}", [games.length])}</button>{/if}
</section>

<style>
	.list { list-style: none; margin: 0; padding: 0; }
	.list li { border-bottom: 1px solid var(--border); }
	.list li:last-child { border-bottom: none; }
	.game { padding: 8px 0; gap: 12px; color: var(--text); align-items: center; }
	.game:hover { text-decoration: none; }
	.res { width: 28px; height: 28px; border-radius: 6px; display: grid; place-items: center; font-family: var(--display); font-weight: 700; flex: none; background: var(--surface-2); color: var(--muted); }
	.res.W { background: var(--ok, #1d6b3c); color: #fff; }
	.res.L { background: var(--danger, #b42318); color: #fff; }
	.score { font-family: var(--display); font-weight: 700; font-size: 1.1rem; min-width: 52px; text-align: right; }
</style>
