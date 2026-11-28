<script lang="ts">
	import { tr, trv } from '#lib/i18n/index.svelte.ts';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { dateTime, time } from '#lib/format.ts';
	import { SPORTS, sport } from '#lib/sports.ts';

	let { data } = $props();
	let error = $state('');
	let editing = $state(false);
	let form = $state({ sports: [] as string[], city: '', bio: '', available: true });
	let open = $state<string | null>(null);

	function edit() {
		form = { sports: [...(data.profile?.sports ?? [])], city: data.profile?.city ?? '', bio: data.profile?.bio ?? '', available: data.profile?.available ?? true };
		editing = true;
	}
	async function run(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			await invalidateAll();
		} catch (e) {
			error = errorText(e);
		}
	}
	const save = () => run(async () => (await api.put('/refs/me', form), (editing = false)));
	const turnOff = () => confirm(tr("Remove your ref profile? Organizations won’t be able to find you.")) && run(() => api.put('/refs/me', { enabled: false }));
	const answer = (id: string, action: 'accept' | 'decline') => run(() => api.post(`/refs/assignments/${id}`, { action }));
</script>

<svelte:head><title>{tr("Refereeing · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:860px">
	<a href="/me" class="back">{tr("← Me")}</a>
	<div class="page-head"><h1><Icon name="whistle" size={28} /> {tr("Refereeing")}</h1></div>
	{#if error}<div class="error-box">{error}</div>{/if}

	<section class="card pad stack">
		{#if editing}
			<h2>{tr("Your ref profile")}</h2>
			<div class="sports">
				{#each SPORTS as s (s.id)}
					<label class="pick" class:on={form.sports.includes(s.id)}><input type="checkbox" checked={form.sports.includes(s.id)} onchange={() => (form.sports = form.sports.includes(s.id) ? form.sports.filter((x) => x !== s.id) : [...form.sports, s.id])} />{s.emoji} {tr(s.label)}</label>
				{/each}
			</div>
			<div class="grid-2">
				<label class="field">{tr("Town or city")} <input bind:value={form.city} /></label>
				<label class="row small" style="align-self:end"><input type="checkbox" bind:checked={form.available} style="width:auto" /> {tr("Available for new games")}</label>
			</div>
			<label class="field">{tr("About you")} <textarea bind:value={form.bio} rows="2" placeholder={tr("Certifications, experience")}></textarea></label>
			<div class="row"><button class="primary" onclick={save}>{tr("Save")}</button><button class="ghost" onclick={() => (editing = false)}>{tr("Cancel")}</button></div>
		{:else if data.profile}
			<div class="row between wrap">
				<div><h2>{tr("You ref {0}", [data.profile.sports.map((s) => tr(sport(s).label)).join(', ') || tr("no sports yet")])}</h2><p class="small muted">{data.profile.city ?? ''}{data.profile.available ? tr(" · taking new games") : tr(" · not taking new games")}</p></div>
				<div class="row"><button class="small" onclick={edit}>{tr("Edit")}</button><button class="small ghost danger" onclick={turnOff}>{tr("Turn off")}</button></div>
			</div>
		{:else}
			<h2>{tr("Do you ref?")}</h2>
			<p class="muted">{tr("Turn on a ref profile and rec centers, leagues and coaches can assign you to games or ask you to ref. You'll see each game's time, place, teams and rosters here.")}</p>
			<div><button class="primary" onclick={edit}>{tr("Set up a ref profile")}</button></div>
		{/if}
	</section>

	<section class="stack">
		<h2>{tr("Your games")}</h2>
		{#each data.games as g (g.assignmentId)}
			<article class="card pad stack" id={g.assignmentId}>
				<div class="row between wrap">
					<span class="kick">{sport(g.sport).emoji} {tr(sport(g.sport).label)} · {trv(g.role)}{g.orgName ? ` · ${g.orgName}` : ''}</span>
					<span class="badge {g.status === 'requested' ? 'warn' : 'ok'}">{g.status === 'requested' ? tr("Asked") : tr("Confirmed")}</span>
				</div>
				<span class="name">{g.title}</span>
				<span>{dateTime(g.startsAt)} – {time(g.endsAt)}</span>
				<span class="small muted">{g.locationName ?? ''}{g.address ? ` · ${g.address}` : ''} {#if g.mapsUrl}<a href={g.mapsUrl} target="_blank" rel="noopener">{tr("Maps ↗")}</a>{/if}</span>
				{#if g.note}<p class="small">“{g.note}” · {g.assignedBy}</p>{/if}
				{#if g.otherRefs.length}<p class="small muted">{tr("Also reffing: {0}", [g.otherRefs.map((r) => `${r.name} (${trv(r.role)})`).join(', ')])}</p>{/if}
				{#if g.status === 'requested'}
					<div class="row"><button class="primary small" onclick={() => answer(g.assignmentId, 'accept')}>{tr("I'll ref it")}</button><button class="small" onclick={() => answer(g.assignmentId, 'decline')}>{tr("Can't make it")}</button></div>
				{:else}
					<div class="row"><button class="small ghost" onclick={() => answer(g.assignmentId, 'decline')}>{tr("Back out")}</button></div>
				{/if}
				<button class="small ghost" style="align-self:flex-start" onclick={() => (open = open === g.assignmentId ? null : g.assignmentId)}>{(open === g.assignmentId ? tr("Hide teams and rosters") : tr("Show teams and rosters"))}</button>
				{#if open === g.assignmentId}
					<div class="teams">
						{#each g.teams as t (t.id)}
							<div class="stack team" style="--c:{t.color}">
								<span class="bold">{t.name}</span>
								<span class="small muted">{(t.coaches.length === 1 ? tr("Coach: {0}", [t.coaches.join(', ')]) : tr("Coaches: {0}", [t.coaches.join(', ')]))}</span>
								{#each t.roster as p}<span class="small"><span class="jersey">{p.jersey ?? '–'}</span> {p.firstName} {p.lastName}</span>{/each}
							</div>
						{/each}
					</div>
				{/if}
			</article>
		{:else}
			<div class="card empty">{(data.profile ? tr("No games yet. When someone assigns you, it shows up here.") : tr("No games yet."))}</div>
		{/each}
	</section>
</div>

<style>
	.kick { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .8rem; color: var(--accent); }
	.name { font-family: var(--display); font-weight: 700; font-size: 1.3rem; }
	.sports { display: flex; flex-wrap: wrap; gap: 6px; }
	.pick { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); border-radius: 999px; padding: 5px 10px; cursor: pointer; font-size: .9rem; }
	.pick input { width: auto; }
	.pick.on { border-color: var(--brand); background: var(--brand-soft); }
	.teams { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
	.team { border-left: 4px solid var(--c); padding-left: 10px; gap: 2px; }
	.jersey { display: inline-block; min-width: 26px; font-family: var(--display); font-weight: 700; }
</style>
