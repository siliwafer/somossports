<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import { time } from '#lib/format.ts';
	import type { OrgGame, OrgSchedule } from '#lib/types.ts';

	/** Organizer mode's Schedule: one day at a time, a column per field, a row per start time. */
	let { orgId, orgName }: { orgId: string; orgName: string } = $props();

	const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
	let dayStart = $state(startOfDay(new Date()));
	let week = $state<OrgSchedule | null>(null);
	let error = $state('');

	// Load a week at a time from the chosen day, so the day strip shows which days have games.
	$effect(() => {
		const from = dayStart;
		api
			.get<OrgSchedule>(`/orgs/${orgId}/schedule?from=${from.toISOString()}&to=${new Date(from.getTime() + 7 * 86400_000).toISOString()}`)
			.then((s) => (week = s))
			.catch((e) => (error = errorText(e)));
	});

	const days = $derived(Array.from({ length: 7 }, (_, i) => new Date(dayStart.getTime() + i * 86400_000)));
	let selected = $state(0);
	const sameDay = (iso: string | null, d: Date) => !!iso && startOfDay(new Date(iso)).getTime() === d.getTime();
	const games = $derived((week?.games ?? []).filter((g) => sameDay(g.startsAt, days[selected])));
	const fields = $derived([...new Set(games.map((g) => g.locationName ?? tr("No field set")))].sort());
	const slots = $derived([...new Set(games.map((g) => g.startsAt!))].sort());
	const at = (slot: string, field: string) => games.filter((g) => g.startsAt === slot && (g.locationName ?? tr("No field set")) === field);
	const count = (d: Date) => (week?.games ?? []).filter((g) => sameDay(g.startsAt, d)).length;
	const move = (n: number) => ((dayStart = new Date(dayStart.getTime() + n * 86400_000)), (selected = 0));
	const label = (g: OrgGame) => tr("{0} vs. {1}", [g.home?.name ?? 'TBD', g.away?.name ?? 'TBD']);
</script>

<div class="stack" style="gap:16px">
	<div class="page-head"><div><span class="kicker">{orgName}</span><h1>{tr("Fields")}</h1></div></div>
	{#if error}<div class="error-box">{error}</div>{/if}
	<div class="days">
		<button class="small ghost" aria-label={tr("Earlier")} onclick={() => move(-7)}>‹</button>
		{#each days as d, i (d.getTime())}
			<button class="day" class:on={i === selected} onclick={() => (selected = i)}>
				<span class="small">{d.toLocaleDateString(dateLocale(), { weekday: 'short' })}</span>
				<span class="bold">{d.getDate()}</span>
				<span class="dots">{count(d) || ''}</span>
			</button>
		{/each}
		<button class="small ghost" aria-label={tr("Later")} onclick={() => move(7)}>›</button>
	</div>
	{#if !games.length}
		<div class="card empty">{tr("No games on {0}.", [days[selected].toLocaleDateString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric' })])}</div>
	{:else}
		<div class="grid-wrap card">
			<table>
				<thead><tr><th>{tr("Time")}</th>{#each fields as f}<th>{f}</th>{/each}</tr></thead>
				<tbody>
					{#each slots as slot (slot)}
						<tr>
							<th class="time">{time(slot)}</th>
							{#each fields as f}
								<td>
									{#each at(slot, f) as g (g.matchId)}
										<a class="game" href="/orgs/{orgId}#{g.divisionId}" style="--h:{g.home?.color ?? '#999'}; --a:{g.away?.color ?? '#999'}">
											<span class="bold">{label(g)}</span>
											<span class="small muted">{g.divisionName}</span>
											<span class="small">
												{#if g.status === 'final'}{tr("Final {0}–{1}", [g.homeScore, g.awayScore])}{:else if g.live}<span class="live">{tr("Live {0}–{1}", [g.live.home, g.live.away])}</span>{:else}{g.refs.length ? `Ref: ${g.refs.map((r) => r.name.split(' ')[0]).join(', ')}` : tr("No ref yet")}{/if}
											</span>
										</a>
									{/each}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.kicker { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .82rem; color: var(--accent); }
	.days { display: flex; gap: 6px; align-items: stretch; overflow-x: auto; }
	.day { display: flex; flex-direction: column; align-items: center; min-width: 54px; padding: 6px 4px; gap: 2px; }
	.day.on { background: var(--brand); color: var(--brand-ink); border-color: var(--brand); }
	.dots { font-size: .75rem; min-height: 1em; color: var(--accent); font-weight: 700; }
	.day.on .dots { color: inherit; }
	.grid-wrap { overflow-x: auto; }
	table { border-collapse: collapse; width: 100%; min-width: 560px; }
	th, td { border-bottom: 1px solid var(--border); padding: 8px; vertical-align: top; text-align: left; }
	thead th { font-family: var(--display); text-transform: uppercase; letter-spacing: .05em; font-size: .85rem; background: var(--surface-2); }
	.time { white-space: nowrap; font-variant-numeric: tabular-nums; width: 80px; }
	.game { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: var(--radius-sm); background: var(--surface-2); color: var(--text); border-left: 4px solid var(--h); border-right: 4px solid var(--a); margin-bottom: 6px; }
	.game:hover { text-decoration: none; filter: brightness(.97); }
	.live { color: #e11d48; font-weight: 700; }
</style>
