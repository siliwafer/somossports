<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { api } from '#lib/client/api.ts';
	import { dayKey, dayParts } from '#lib/format.ts';
	import EventCard from '#lib/components/EventCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import type { EventSearch, TeamEvent } from '#lib/types.ts';

	let q = $state(page.url.searchParams.get('q') ?? '');
	let result = $state<EventSearch | null>(null);
	let searching = $state(false);
	let error = $state<string | null>(null);
	let input: HTMLInputElement;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let latest = 0;

	async function search(text: string) {
		const mine = ++latest;
		if (!text.trim()) {
			result = null;
			error = null;
			return;
		}
		searching = true;
		try {
			const r = await api.get<EventSearch>(`/events/search?q=${encodeURIComponent(text.trim())}`);
			if (mine === latest) {
				result = r;
				error = null;
			}
		} catch (e) {
			if (mine === latest) error = (e as Error).message;
		} finally {
			if (mine === latest) searching = false;
		}
	}

	function typed() {
		clearTimeout(timer);
		timer = setTimeout(() => {
			// Keep the words in the address, so Back returns to the same results.
			const url = new URL(page.url.href);
			if (q.trim()) url.searchParams.set('q', q.trim());
			else url.searchParams.delete('q');
			replaceState(url, {});
			search(q);
		}, 250);
	}

	onMount(() => {
		input.focus();
		if (q) search(q);
	});

	const byDay = (events: TeamEvent[]) => {
		const out: [string, TeamEvent[]][] = [];
		for (const e of events) {
			const k = dayKey(e.startsAt);
			const last = out.at(-1);
			if (last && last[0] === k) last[1].push(e);
			else out.push([k, [e]]);
		}
		return out;
	};
	const groups = $derived(
		result
			? [
					{ title: tr("Upcoming"), days: byDay(result.upcoming) },
					{ title: tr("Past"), days: byDay(result.past) }
				].filter((g) => g.days.length)
			: []
	);
</script>

<svelte:head><title>{tr("Search the schedule · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:20px">
	<div class="page-head">
		<div class="row" style="gap:10px">
			<a class="icon-btn" href="/" aria-label={tr("Back")}><Icon name="back" size={20} /></a>
			<h1>{tr("Search")}</h1>
		</div>
	</div>

	<label class="search">
		<Icon name="search" size={18} />
		<input
			bind:this={input}
			bind:value={q}
			oninput={typed}
			type="search"
			enterkeyhint="search"
			placeholder={tr("Team, opponent, place or kid")}
			aria-label={tr("Search the schedule")}
		/>
		{#if q}<button class="ghost clear" onclick={() => { q = ''; typed(); input.focus(); }} aria-label={tr("Clear")}><Icon name="x" size={16} /></button>{/if}
	</label>

	{#if error}
		<p class="error">{error}</p>
	{:else if !q.trim()}
		<p class="faint">{tr("Search a year back and a year ahead: games, practices, opponents, fields and kids.")}</p>
	{:else if result && !groups.length && !searching}
		<div class="card empty">{tr("No events match “{0}”.", [q.trim()])}</div>
	{/if}

	{#each groups as g (g.title)}
		<section class="stack" style="gap:12px">
			<span class="kicker">{g.title}</span>
			{#each g.days as [key, events] (key)}
				{@const d = dayParts(events[0].startsAt)}
				<div class="stack" style="gap:10px">
					<h2 class="day">
						<span class="wd">{d.rel ?? d.weekday}</span>
						<span class="dt">{d.rel ? `${d.weekday} ${d.date}` : d.date}</span>
					</h2>
					{#each events as e (e.id)}
						<EventCard event={e} />
					{/each}
				</div>
			{/each}
		</section>
	{/each}
</div>

<style>
	.search { display: flex; align-items: center; gap: 8px; background: var(--surface); border: 1px solid var(--border); border-radius: 999px; padding: 4px 6px 4px 14px; }
	.search input { flex: 1; border: none; background: transparent; padding: 8px 0; font-size: 1.05rem; }
	.search input:focus { outline: none; }
	.search input::-webkit-search-cancel-button { display: none; }
	.clear { padding: 6px; border-radius: 999px; }
	.day { display: flex; align-items: baseline; gap: 10px; font-size: 1.3rem; }
	.day::after { content: ''; flex: 1; height: 1.5px; background: var(--rule); align-self: center; margin-top: -4px; }
	.day .dt { color: var(--muted); font-size: 1rem; letter-spacing: .04em; }
</style>
