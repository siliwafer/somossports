<script lang="ts">
	import { tr, trv } from '#lib/i18n/index.svelte.ts';
	/** Game video link, subs and refs for an event page. Loads its own data. */
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import type { AvailableSub, EventDetail, RefProfile, SubRequest } from '#lib/types.ts';

	let { ev }: { ev: EventDetail } = $props();
	let subs = $state<SubRequest[]>([]);
	let refs = $state<{ id: string; userId: string; name: string; role: string; status: string }[]>([]);
	let available = $state<RefProfile[]>([]);
	let error = $state('');
	let asking = $state(false);
	let spots = $state(1);
	let position = $state('');
	let note = $state('');
	let pickingRef = $state(false);
	const upcoming = $derived(Date.parse(ev.endsAt) > Date.now() && ev.status === 'scheduled');

	async function load() {
		[subs, refs] = await Promise.all([api.get<SubRequest[]>(`/events/${ev.id}/subs`), api.get<typeof refs>(`/events/${ev.id}/refs`)]);
	}
	async function run(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			await load();
		} catch (e) {
			error = errorText(e);
		}
	}
	const ask = () =>
		run(async () => {
			await api.post(`/events/${ev.id}/subs`, { spots, position: position || null, note: note || null });
			asking = false;
		});
	// Players who said they're available to sub in this sport (for the coach).
	let subPool = $state<AvailableSub[] | null>(null);
	let asked = $state<Record<string, boolean>>({});
	async function loadAvailable() {
		subPool = await api.get<AvailableSub[]>(`/teams/${ev.teamId}/available-subs`);
	}
	async function invite(requestId: string, userId: string) {
		await run(() => api.post(`/subs/${requestId}/invite`, { userId }));
		asked[userId] = true;
	}
	const decide = (offerId: string, action: 'accept' | 'decline') => run(() => api.post(`/subs/offers/${offerId}`, { action }));
	const removeSub = (offerId: string, name: string) => confirm(tr('Take {0} off as a sub? Their family is told and the game leaves their schedule.', [name])) && run(() => api.post(`/subs/offers/${offerId}`, { action: 'remove' }));
	const cancelReq = (id: string) => confirm(tr("Stop looking for subs?")) && run(() => api.del(`/subs/${id}`));
	async function openRefs() {
		pickingRef = !pickingRef;
		if (pickingRef) available = await api.get<RefProfile[]>(`/refs?sport=${ev.sport}`).catch(() => []);
	}
	const requestRef = (r: RefProfile) => run(async () => {
		await api.post('/refs/assignments', { eventId: ev.matchId ? undefined : ev.id, matchId: ev.matchId ?? undefined, refUserId: r.userId, mode: 'request' });
		pickingRef = false;
	});
	const removeRef = (id: string) => run(() => api.del(`/refs/assignments/${id}`));

	onMount(() => void load().catch((e) => (error = errorText(e))));
</script>

{#if error}<div class="error-box">{error}</div>{/if}

<a class="card pad row video" href="/events/{ev.id}/video">
	<Icon name="video" size={22} />
	<span class="grow"><span class="bold">{tr("Game video")}</span><br /><span class="small muted">{tr("Watch live, recordings, moments and clips. Parents can go live from an hour before.")}</span></span>
	<span class="faint">›</span>
</a>

{#if subs.length || (ev.canManage && upcoming && !ev.asSub)}
	<section class="card pad stack">
		<div class="row between wrap">
			<h2><Icon name="hand" size={20} /> {tr("Subs")}</h2>
			{#if ev.canManage && upcoming && !asking}<button class="small" onclick={() => (asking = true)}>{tr("Ask for subs")}</button>{/if}
		</div>
		{#if asking}
			<div class="row wrap">
				<label class="field" style="max-width:90px">{tr("How many")} <input type="number" min="1" max="20" bind:value={spots} /></label>
				<label class="field" style="max-width:180px">{tr("Position")} <input bind:value={position} placeholder={tr("Any")} /></label>
				<label class="field grow">{tr("Note")} <input bind:value={note} placeholder={tr("Ages, experience, what to bring")} /></label>
			</div>
			<p class="small muted">{tr("Families nearby see it on Find a team for the next week (time, town and venue name; the address only once you accept them).")}</p>
			<div class="row"><button class="primary small" onclick={ask}>{tr("Post request")}</button><button class="small ghost" onclick={() => (asking = false)}>{tr("Cancel")}</button></div>
		{/if}
		{#each subs as r (r.id)}
			<div class="stack req">
				<div class="row between wrap">
					<span><span class="bold">{tr("{0}/{1} filled", [r.filled, r.spots])}</span>{r.position ? ` · ${r.position}` : ''} <span class="badge {r.status === 'open' ? 'warn' : 'ok'}">{trv(r.status)}</span></span>
					{#if ev.canManage && r.status !== 'cancelled'}<button class="small ghost" onclick={() => cancelReq(r.id)}>{tr("Stop looking")}</button>{/if}
				</div>
				{#if r.note}<p class="small muted">{r.note}</p>{/if}
				{#each r.offers as o (o.id)}
					<div class="row wrap offer">
						<span class="grow"><span class="bold">{o.playerName}</span> · {o.age} <span class="small muted">{tr("offered by {0} {1}", [o.offeredBy, ago(o.createdAt)])}</span>{#if o.message}<br /><span class="small">“{o.message}”</span>{/if}</span>
						{#if o.status === 'pending' && r.canDecide}
							<button class="small primary" onclick={() => decide(o.id, 'accept')}>{tr("Accept")}</button>
							<button class="small" onclick={() => decide(o.id, 'decline')}>{tr("Decline")}</button>
						{:else}
							<span class="badge {o.status === 'accepted' ? 'ok' : ''}">{trv(o.status)}</span>
							{#if o.status === 'accepted' && r.canDecide}<button class="small ghost" onclick={() => removeSub(o.id, o.playerName)}>{tr('Remove')}</button>{/if}
						{/if}
					</div>
				{:else}
					<p class="small faint">{tr("No offers yet.")}</p>
				{/each}
				{#if ev.canManage && r.status === 'open'}
					{#if subPool === null}
						<button class="small ghost" onclick={loadAvailable}>{tr("Players available to sub nearby")}</button>
					{:else}
						{#each subPool as a (a.userId)}
							<div class="row wrap offer">
								<span class="grow"><span class="bold">{a.name}</span> · {a.age} <span class="small muted">{a.positions ?? ''}{a.city ? ` · ${a.city}` : ''}</span></span>
								{#if asked[a.userId]}<span class="badge">{tr("Asked")}</span>{:else}<button class="small" onclick={() => invite(r.id, a.userId)}>{tr("Ask")}</button>{/if}
							</div>
						{:else}
							<p class="small faint">{tr("Nobody has said they’re available for this sport yet.")}</p>
						{/each}
					{/if}
				{/if}
			</div>
		{/each}
	</section>
{/if}

{#if refs.length || ev.canManage}
	<section class="card pad stack">
		<div class="row between wrap">
			<h2><Icon name="whistle" size={20} /> {tr("Refs")}</h2>
			{#if ev.canManage && upcoming && !ev.matchId}<button class="small" onclick={openRefs}>{pickingRef ? tr("Close") : tr("Request a ref")}</button>{:else if ev.matchId}<span class="small muted">{tr("The league assigns refs for this game.")}</span>{/if}
		</div>
		{#each refs as r (r.id)}
			<div class="row"><span class="grow bold">{r.name}</span><span class="small muted">{trv(r.role)}</span><span class="badge {r.status === 'requested' ? 'warn' : 'ok'}">{r.status === 'requested' ? tr('Asked') : tr('Confirmed')}</span>{#if ev.canManage && !ev.matchId}<button class="small ghost" onclick={() => removeRef(r.id)}>×</button>{/if}</div>
		{:else}
			<p class="small muted">{tr("No refs on this game yet.")}</p>
		{/each}
		{#if pickingRef}
			{#each available as r (r.userId)}
				<div class="row"><span class="grow"><span class="bold">{r.name}</span> <span class="small muted">{r.city ?? ''} · {r.sports.join(', ')}</span></span><button class="small" onclick={() => requestRef(r)}>{tr("Ask")}</button></div>
			{:else}
				<p class="small muted">{tr("No refs for this sport have a profile yet.")}</p>
			{/each}
		{/if}
	</section>
{/if}

<style>
	.video { color: var(--text); gap: 12px; }
	.video:hover { text-decoration: none; }
	.req { border-top: 1px solid var(--border); padding-top: 8px; }
	.offer { padding: 6px 0; }
</style>
