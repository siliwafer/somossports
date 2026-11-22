<script lang="ts">
	import { tr, trv } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { time } from '#lib/format.ts';
	import type { GameSheet } from '#lib/types.ts';

	/** Live score: a scoreboard for everyone, and the scorebook for whoever keeps score. */
	let { eventId, compact = false }: { eventId: string; compact?: boolean } = $props();

	let sheet = $state<GameSheet | null>(null);
	let error = $state('');
	let busy = $state(false);
	let player = $state<string>('');

	const s = $derived(sheet?.score ?? null);
	const kindLabel = (id: string) => sheet?.kinds.find((k) => k.id === id)?.label ?? id;
	const theirPoints = $derived([...new Set((sheet?.kinds ?? []).filter((k) => k.points > 0).map((k) => k.points))].sort((a, b) => a - b));
	const scoring = $derived((sheet?.stats ?? []).filter((x) => x.points > 0));

	async function load() {
		try {
			sheet = await api.get<GameSheet>(`/events/${eventId}/score`);
		} catch (e) {
			error = errorText(e);
		}
	}

	async function act(fn: () => Promise<GameSheet>) {
		error = '';
		busy = true;
		try {
			sheet = await fn();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	const setScore = (body: Record<string, unknown>) => act(() => api.put<GameSheet>(`/events/${eventId}/score`, body));
	const stat = (statId: string, side: 'us' | 'them' = 'us') => act(() => api.post<GameSheet>(`/events/${eventId}/stats`, { stat: statId, side, playerId: side === 'us' ? player || null : null }));
	const theirs = (points: number) => {
		const k = sheet!.kinds.find((x) => x.points === points)!;
		return stat(k.id, 'them');
	};
	const undo = (id: string) => act(() => api.del<GameSheet>(`/stats/${id}`));
	const keeper = (userId: string) => act(() => api.put<GameSheet>(`/events/${eventId}/scorekeeper`, { userId: userId || null }));

	onMount(() => {
		load();
		const t = setInterval(() => {
			if (document.visibilityState === 'visible' && sheet?.score?.status === 'live' && !busy) load();
		}, 5000);
		return () => clearInterval(t);
	});
</script>

{#if sheet && (sheet.score || sheet.canKeep)}
	<section class="card pad stack score" class:compact>
		{#if s}
			<div class="board">
				<div class="side"><span class="team">{s.teamName}</span><span class="num">{s.us}</span></div>
				<div class="mid">
					{#if s.status === 'live'}<span class="live"><span class="dot"></span> {tr("Live")}</span>{:else}<span class="final">{tr("Final")}</span>{/if}
					{#if s.period}<span class="small muted">{tr(s.period)}</span>{/if}
				</div>
				<div class="side right"><span class="team">{s.opponent ?? tr("Opponent")}</span><span class="num">{s.them}</span></div>
			</div>
		{/if}
		{#if error}<div class="error-box">{error}</div>{/if}

		{#if sheet.canKeep && !compact}
			{#if !s}
				<button class="primary" disabled={busy} onclick={() => setScore({ period: sheet!.periods[0] })}><Icon name="bolt" size={16} /> {tr("Start keeping score")}</button>
				<p class="small muted">{tr("Everyone on the team sees the score live on Today, and gets the final with a recap.")}</p>
			{:else if s.status === 'live'}
				<div class="row wrap">
					<select value={s.period ?? ''} onchange={(e) => setScore({ period: e.currentTarget.value })} aria-label={tr("Period")} style="width:auto">
						{#each sheet.periods as p}<option value={p}>{tr(p)}</option>{/each}
					</select>
					<span class="grow"></span>
					<button class="small" disabled={busy || !s.us} onclick={() => setScore({ us: s.us - 1 })} aria-label={tr("Take a point off us")}>{tr("−1 us")}</button>
					<button class="small" disabled={busy || !s.them} onclick={() => setScore({ them: s.them - 1 })} aria-label={tr("Take a point off them")}>{tr("−1 them")}</button>
				</div>
				<div class="stack tight">
					<span class="small bold">{tr("Who?")}</span>
					<div class="row wrap chips">
						<button class="chip" class:on={!player} onclick={() => (player = '')}>{tr("Team")}</button>
						{#each sheet.players as p (p.id)}
							<button class="chip" class:on={player === p.id} onclick={() => (player = p.id)}>{p.jersey ? `#${p.jersey} ` : ''}{p.firstName}</button>
						{/each}
					</div>
				</div>
				<div class="row wrap">
					{#each sheet.kinds as k (k.id)}
						<button class:primary={k.points > 0} disabled={busy} onclick={() => stat(k.id)}>{tr(k.label)}{k.points > 1 ? ` (+${k.points})` : ''}</button>
					{/each}
				</div>
				<div class="row wrap">
					<span class="small bold">{s.opponent ?? tr("Them")}:</span>
					{#each theirPoints as p}<button class="small" disabled={busy} onclick={() => theirs(p)}>+{p}</button>{/each}
					<span class="grow"></span>
					<button class="danger" disabled={busy} onclick={() => confirm(tr("End the game and send everyone the final score?")) && setScore({ status: 'final' })}>{tr("Final")}</button>
				</div>
			{:else}
				<button class="small ghost" disabled={busy} onclick={() => setScore({ status: 'live' })}>{tr("Reopen to fix the score")}</button>
			{/if}
			{#if sheet.helpers.length}
				<label class="row small">{tr("Scorekeeper")}
					<select value={sheet.scorekeeper?.id ?? ''} onchange={(e) => keeper(e.currentTarget.value)} style="width:auto">
						<option value="">{tr("Coaches only")}</option>
						{#each sheet.helpers as h (h.id)}<option value={h.id}>{h.name}</option>{/each}
					</select>
				</label>
			{/if}
		{/if}

		{#if sheet.recap}<p class="recap">{sheet.recap}</p>{/if}

		{#if !compact && (sheet.canKeep ? sheet.stats : scoring).length}
			<details open={sheet.canKeep}>
				<summary class="small bold">{sheet.canKeep ? tr("Scorebook") : tr("Scoring")}</summary>
				<ul class="log">
					{#each [...(sheet.canKeep ? sheet.stats : scoring)].reverse() as x (x.id)}
						<li class="row">
							<span class="small faint">{x.period ? tr(x.period) : ''} {time(x.createdAt)}</span>
							<span class="grow">{x.side === 'them' ? (s?.opponent ?? tr("Them")) : (x.playerName ?? tr("Team"))}: {kindLabel(x.stat)}</span>
							{#if sheet.canKeep && s?.status === 'live'}<button class="small ghost" aria-label={tr("Undo")} onclick={() => undo(x.id)}>×</button>{/if}
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</section>
{/if}

<style>
	.score { border-top: 4px solid var(--accent); }
	.board { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; }
	.side { display: flex; flex-direction: column; gap: 2px; }
	.side.right { text-align: right; }
	.team { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .04em; font-size: .9rem; color: var(--muted); }
	.num { font-family: var(--display); font-weight: 700; font-size: 3rem; line-height: 1; font-variant-numeric: tabular-nums; }
	.compact .num { font-size: 2rem; }
	.mid { display: flex; flex-direction: column; align-items: center; gap: 2px; }
	.live { color: #e11d48; font-weight: 700; display: inline-flex; align-items: center; gap: 5px; text-transform: uppercase; font-size: .8rem; letter-spacing: .08em; }
	.final { font-weight: 700; text-transform: uppercase; font-size: .8rem; letter-spacing: .08em; }
	.dot { width: 8px; height: 8px; border-radius: 50%; background: #e11d48; animation: pulse 1.4s infinite; }
	@keyframes pulse { 50% { opacity: .3; } }
	.tight { gap: 6px; }
	.chips { gap: 6px; }
	.chip { padding: 4px 10px; border-radius: 999px; font-size: .85rem; min-height: 0; }
	.chip.on { background: var(--brand); color: var(--brand-ink); border-color: var(--brand); }
	.recap { margin: 0; padding: 10px 12px; background: var(--surface-2); border-radius: var(--radius-sm); }
	.log { list-style: none; padding: 0; margin: 6px 0 0; display: flex; flex-direction: column; gap: 2px; }
	.log li { border-bottom: 1px solid var(--border); padding: 3px 0; }
</style>
