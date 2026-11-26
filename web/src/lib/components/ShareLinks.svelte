<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import type { ShareLink, ShareableClip } from '#lib/types.ts';

	let { playerId, firstName }: { playerId: string; firstName: string } = $props();
	type ScoutOpt = { id: string; name: string; organization: string | null; title: string | null; email: string | null; event: string; at: string };
	let links = $state<ShareLink[]>([]);
	let scouts = $state<ScoutOpt[]>([]);
	let clips = $state<ShareableClip[]>([]);
	let open = $state(false);
	let error = $state('');
	let copied = $state('');
	const FIELDS = [['photo', 'Photo'], ['school', 'School'], ['grad', 'Graduation'], ['gpa', 'GPA'], ['stats', 'Season stats'], ['clips', 'Highlights'], ['email', 'Email'], ['phone', 'Phone'], ['instagram', 'Instagram']] as const;
	let f = $state({ scoutId: '', recipientName: '', recipientOrg: '', recipientEmail: '', note: '', include: ['photo', 'school', 'grad', 'gpa', 'stats', 'clips'] as string[], clipIds: [] as string[], sendEmail: true });

	async function load() {
		[links, scouts, clips] = await Promise.all([
			api.get<ShareLink[]>(`/players/${playerId}/share-links`),
			api.get<ScoutOpt[]>(`/players/${playerId}/scouts`),
			api.get<ShareableClip[]>(`/players/${playerId}/shareable-clips`)
		]);
	}
	$effect(() => {
		load().catch((e) => (error = errorText(e)));
	});
	const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
	function pickScout(id: string) {
		f.scoutId = id;
		const s = scouts.find((x) => x.id === id);
		if (s) { f.recipientName = s.name; f.recipientOrg = s.organization ?? ''; f.recipientEmail = s.email ?? ''; }
	}
	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			const l = await api.post<ShareLink>(`/players/${playerId}/share-links`, { ...f, scoutId: f.scoutId || undefined });
			links = [l, ...links];
			open = false;
			copy(l);
		} catch (err) { error = errorText(err); }
	}
	async function copy(l: ShareLink) {
		await navigator.clipboard?.writeText(l.url).catch(() => {});
		copied = l.id;
		setTimeout(() => (copied = ''), 1500);
	}
	async function revoke(l: ShareLink) {
		if (!confirm(tr("Turn off the link for {0}? It stops working right away.", [l.recipientName]))) return;
		await api.del(`/share-links/${l.id}`);
		links = links.map((x) => (x.id === l.id ? { ...x, active: false } : x));
	}
</script>

<div class="stack" style="gap:10px">
	<div class="row between wrap">
		<span class="section-title">{tr("Shared with scouts")}</span>
		{#if !open}<button class="small primary" type="button" onclick={() => (open = true)}>{tr("Share {0}'s profile", [firstName])}</button>{/if}
	</div>
	{#if open}
		<form class="stack sub" onsubmit={create}>
			{#if scouts.length}
				<label class="field">{tr("Scout from an event")}
					<select value={f.scoutId} onchange={(e) => pickScout(e.currentTarget.value)}>
						<option value="">{tr("Someone else…")}</option>
						{#each scouts as s (s.id)}<option value={s.id}>{s.name}{s.organization ? `, ${s.organization}` : ''} · {s.event}</option>{/each}
					</select>
				</label>
			{/if}
			<div class="grid">
				<label class="field">{tr("Name")} <input bind:value={f.recipientName} required /></label>
				<label class="field">{tr("School or club")} <input bind:value={f.recipientOrg} /></label>
				<label class="field">{tr("Email")} <input type="email" bind:value={f.recipientEmail} /></label>
			</div>
			<span class="section-title">{tr("Include")}</span>
			<div class="row wrap">{#each FIELDS as [k, label] (k)}<button type="button" class="chip" class:sel={f.include.includes(k)} onclick={() => (f.include = toggle(f.include, k))}>{tr(label)}</button>{/each}</div>
			{#if f.include.includes('clips')}
				<span class="section-title">{tr("Highlights")}</span>
				{#each clips as c (c.id)}
					<label class="row small"><input type="checkbox" style="width:auto" checked={f.clipIds.includes(c.id)} onchange={() => (f.clipIds = toggle(f.clipIds, c.id))} /> {c.title} <span class="faint">· {c.eventLabel} · {c.seconds}s{c.tagged ? ` · ${firstName} tagged` : ''}</span></label>
				{:else}<p class="tiny faint">{tr("No clips from {0}'s games yet.", [firstName])}</p>{/each}
			{/if}
			<label class="field">{tr("Note")} <textarea rows="2" bind:value={f.note} placeholder={tr("Thanks for coming to the showcase. I play center back…")}></textarea></label>
			{#if f.recipientEmail}<label class="row small"><input type="checkbox" style="width:auto" bind:checked={f.sendEmail} /> {tr("Email them the link")}</label>{/if}
			{#if error}<div class="error-box">{error}</div>{/if}
			<div class="row"><button class="primary small">{tr("Create link")}</button><button type="button" class="ghost small" onclick={() => (open = false)}>{tr("Cancel")}</button></div>
		</form>
	{/if}
	{#each links as l (l.id)}
		<div class="row link" class:off={!l.active}>
			<div class="grow">
				<b>{l.recipientName}</b>{#if l.recipientOrg}<span class="muted small"> · {l.recipientOrg}</span>{/if}
				<div class="small" class:muted={!l.views}>
					{#if !l.active}{tr("Turned off")}{:else if l.views}{(l.views === 1 ? tr("Opened once · last {0}", [ago(l.lastViewedAt!)]) : tr("Opened {0} times · last {1}", [l.views, ago(l.lastViewedAt!)]))}{:else}{tr("Not opened yet")}{/if}
				</div>
			</div>
			{#if l.active}
				<button class="small" type="button" onclick={() => copy(l)}>{copied === l.id ? tr("Copied!") : tr("Copy link")}</button>
				<button class="small ghost danger" type="button" onclick={() => revoke(l)}>{tr("Turn off")}</button>
			{/if}
		</div>
	{:else}
		{#if !open}<p class="tiny faint">{tr("Send a scout a private link to {0}'s profile, stats and highlights. You'll see when they open it.", [firstName])}</p>{/if}
	{/each}
</div>

<style>
	.sub { background: var(--surface-2); padding: 12px; border-radius: var(--radius-sm); }
	.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
	.link { padding: 8px 0; border-top: 1px solid var(--border); }
	.off { opacity: .6; }
</style>
