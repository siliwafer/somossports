<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { page } from '$app/state';
	import { refreshAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import type { CalendarFeed, FeedScope } from '#lib/types.ts';

	let { data } = $props();
	let error = $state('');
	let copied = $state('');

	type Option = { scope: FeedScope; scopeId: string | null; label: string; hint: string; color?: string };
	const options = $derived<Option[]>([
		...(data.household?.players.length ? [{ scope: 'household' as const, scopeId: null, label: tr("Whole family"), hint: tr("Every player, every team") }] : []),
		...(data.household?.players ?? []).map((p) => ({ scope: 'player' as const, scopeId: p.id, label: p.firstName, hint: tr("Just their games and practices"), color: p.color })),
		...data.teams.map((t) => ({ scope: 'team' as const, scopeId: t.id, label: t.name, hint: tr("The whole team schedule"), color: t.color })),
		{ scope: 'mine', scopeId: null, label: tr("My days"), hint: tr("Only events you coach or drive") }
	]);
	const has = (o: Option) => data.feeds.find((f) => f.scope === o.scope && f.scopeId === o.scopeId);
	const focusTeam = page.url.searchParams.get('team');

	async function run(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			await refreshAll();
		} catch (e) {
			error = errorText(e);
		}
	}

	const create = (o: Option) => run(() => api.post<CalendarFeed>('/calendar/feeds', { scope: o.scope, scopeId: o.scopeId }));
	const rotate = (f: CalendarFeed) => confirm(tr("Make a new link? Calendars using the old link stop updating and need to subscribe again.")) && run(() => api.post(`/calendar/feeds/${f.id}/rotate`));
	const remove = (f: CalendarFeed) => confirm(tr("Delete “{0}”? Subscribed calendars will stop updating.", [f.name])) && run(() => api.del(`/calendar/feeds/${f.id}`));
	const setAlarm = (f: CalendarFeed, v: number) => run(() => api.patch(`/calendar/feeds/${f.id}`, { alarmMinutes: v }));
	async function copy(f: CalendarFeed) {
		await navigator.clipboard.writeText(f.httpsUrl);
		copied = f.id;
		setTimeout(() => (copied = ''), 1500);
	}
</script>

<svelte:head><title>{tr("Calendar sync · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:860px">
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:10px">
		<h1>{tr("Calendar sync")}</h1>
		<p class="muted" style="max-width:60ch">{tr("Subscribe once. New teams, seasons, time changes and cancellations show up in your phone's calendar on their own.")}</p>
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	{#each data.feeds as f (f.id)}
		<section class="card pad stack feed" class:focus={focusTeam && f.scopeId === focusTeam}>
			<div class="row between wrap">
				<div>
					<h2>{f.name}</h2>
					<p class="small muted">{f.lastFetchedAt ? `Last checked by a calendar app ${ago(f.lastFetchedAt)}` : tr("Not subscribed anywhere yet")}</p>
				</div>
				<label class="row small">{tr("Reminder")}
					<select style="width:auto" value={f.alarmMinutes} onchange={(e) => setAlarm(f, Number(e.currentTarget.value))}>
						<option value={0}>{tr("None")}</option><option value={30}>{tr("30 min before arrival")}</option><option value={60}>{tr("1 hour before arrival")}</option><option value={120}>{tr("2 hours before arrival")}</option><option value={1440}>{tr("1 day before")}</option>
					</select>
				</label>
			</div>
			<div class="row wrap">
				<a class="btn btn-primary" href={f.webcalUrl}>{tr("Apple Calendar")}</a>
				<a class="btn" href={f.googleUrl} target="_blank" rel="noopener">{tr("Google Calendar")}</a>
				<a class="btn" href={f.outlookUrl} target="_blank" rel="noopener">{tr("Outlook")}</a>
				<button onclick={() => copy(f)}>{copied === f.id ? tr("Copied!") : tr("Copy link")}</button>
			</div>
			<details class="small">
				<summary class="muted">{tr("Link and options")}</summary>
				<div class="stack" style="margin-top:8px">
					<code class="inline" style="word-break:break-all">{f.webcalUrl}</code>
					<p class="faint">{tr("This link is private to you: anyone who has it can see these events. If it was shared by mistake, make a new one.")}</p>
					<div class="row"><button class="small" onclick={() => rotate(f)}>{tr("New link")}</button><button class="small danger" onclick={() => remove(f)}>{tr("Delete feed")}</button></div>
				</div>
			</details>
		</section>
	{/each}

	<section class="card pad stack">
		<h2>{data.feeds.length ? tr("Add another calendar") : tr("Choose what to sync")}</h2>
		<div class="opts">
			{#each options as o (o.scope + (o.scopeId ?? ''))}
				{@const existing = has(o)}
				<button class="opt" class:done={!!existing} disabled={!!existing} onclick={() => create(o)}>
					<span class="row">{#if o.color}<span class="dot" style="background:{o.color}"></span>{/if}<span class="bold">{tr(o.label)}</span></span>
					<span class="small muted">{existing ? tr("Already set up") : o.hint}</span>
				</button>
			{/each}
		</div>
	</section>

	<section class="card pad stack">
		<h2><Icon name="bolt" size={20} /> {tr("Instant sync")}</h2>
		<p class="small muted">{tr("Subscribed calendars refresh on the calendar app's schedule, and Google can take many hours. For changes within seconds, turn on")} <b>{tr("Instant sync")}</b> {tr("in the Somos Sports iPhone or Android app. It writes events straight into your phone's calendar (Apple EventKit on iPhone, your Google calendar on Android).")}</p>
	</section>
</div>

<style>
	.feed.focus { outline: 2px solid var(--brand); }
	.opts { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
	.opt { flex-direction: column; align-items: flex-start; text-align: left; white-space: normal; padding: 12px; font-weight: 400; }
	.opt.done { opacity: 0.6; }
</style>
