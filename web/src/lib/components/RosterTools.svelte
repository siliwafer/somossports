<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { api } from '#lib/client/api.ts';
	import Icon from './Icon.svelte';
	import type { RosterProfile } from '#lib/types.ts';

	let { teamId }: { teamId: string } = $props();
	let rows = $state<RosterProfile[]>([]);
	let showDetails = $state(false);
	let showPdf = $state(false);
	const FIELDS = [
		['position', 'Position'],
		['photo', 'Photo'],
		['birthdate', 'Birthday'],
		['school', 'School'],
		['grad', 'Graduation'],
		['gpa', 'GPA'],
		['email', 'Email'],
		['phone', 'Phone']
	] as const;
	let fields = $state<string[]>(['position']);
	let note = $state('');

	$effect(() => {
		api.get<RosterProfile[]>(`/teams/${teamId}/profiles`).then((r) => (rows = r));
	});
	const sharedCount = $derived(rows.filter((r) => r.shared).length);
	const pdfUrl = $derived(`/api/v1/teams/${teamId}/roster-pdf?fields=${fields.join(',')}${note ? `&note=${encodeURIComponent(note)}` : ''}`);
	const toggle = (f: string) => (fields = fields.includes(f) ? fields.filter((x) => x !== f) : [...fields, f]);
	const grad = (d: string | null) => (d ? new Date(`${d.slice(0, 7)}-01T12:00:00`).toLocaleDateString(dateLocale(), { month: 'short', year: 'numeric' }) : '');
</script>

<section class="card pad stack">
	<div class="row between wrap">
		<h2><Icon name="lock" size={18} /> {tr("Player details")}</h2>
		<div class="row">
			<button class="small" onclick={() => (showDetails = !showDetails)}>{showDetails ? tr("Hide") : `Show (${sharedCount} of ${rows.length} shared)`}</button>
			<button class="small primary" onclick={() => (showPdf = !showPdf)}>{tr("Roster PDF")}</button>
		</div>
	</div>
	<p class="small muted">{tr("Players and parents choose whether to share contact, school, graduation, GPA and photo with this team. Only coaches and managers see them.")}</p>

	{#if showPdf}
		<div class="sub stack">
			<span class="section-title">{tr("Include")}</span>
			<div class="row wrap">
				<span class="chip sel">{tr("Jersey & name")}</span>
				{#each FIELDS as [k, label] (k)}<button type="button" class="chip" class:sel={fields.includes(k)} onclick={() => toggle(k)}>{tr(label)}</button>{/each}
			</div>
			<label class="field">{tr("Note at the top")} <input bind:value={note} maxlength="200" placeholder={tr("For the scorer's table at the Surf Cup")} /></label>
			{#if fields.some((f) => !['position', 'birthdate'].includes(f))}
				<p class="tiny faint">{(sharedCount === 1 ? tr("Private details print only for the 1 player who shared them with the team.") : tr("Private details print only for the {0} players who shared them with the team.", [sharedCount]))}</p>
			{/if}
			<div class="row"><a class="btn primary small" href={pdfUrl} target="_blank" rel="noopener">{tr("Open PDF")}</a><a class="btn small" href="{pdfUrl}&download=1">{tr("Download")}</a></div>
		</div>
	{/if}

	{#if showDetails}
		<div class="table-wrap">
			<table>
				<thead><tr><th>#</th><th>{tr("Player")}</th><th>{tr("School")}</th><th>{tr("Grad")}</th><th>{tr("GPA")}</th><th>{tr("Contact")}</th></tr></thead>
				<tbody>
					{#each rows as r (r.playerId)}
						<tr class:dim={!r.shared}>
							<td class="num">{r.jersey ?? ''}</td>
							<td>
								<div class="row" style="gap:8px">
									<span class="ph">{#if r.photoUrl}<img src={r.photoUrl} alt="" />{:else}{r.firstName[0]}{/if}</span>
									<span><b>{r.firstName} {r.lastName}</b>{#if r.position}<br /><span class="tiny muted">{r.position}</span>{/if}</span>
								</div>
							</td>
							{#if r.shared}
								<td>{r.school ?? ''}</td><td>{grad(r.gradDate)}</td><td>{r.gpa?.toFixed(2) ?? ''}</td>
								<td class="small">{#if r.email}<a href="mailto:{r.email}">{r.email}</a>{/if}{#if r.phone}<br /><a href="tel:{r.phone}">{r.phone}</a>{/if}</td>
							{:else}
								<td colspan="4" class="small faint">{tr("Not shared with the team")}</td>
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	.sub { background: var(--surface-2); padding: 12px; border-radius: var(--radius-sm); }
	.table-wrap { overflow-x: auto; }
	table { width: 100%; border-collapse: collapse; font-size: .9rem; }
	th { text-align: left; font-size: .72rem; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); padding: 6px 8px; border-bottom: 1px solid var(--border); }
	td { padding: 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }
	.num { font-family: var(--display); font-weight: 700; font-size: 1.1rem; }
	.dim b { color: var(--muted); }
	.ph { width: 30px; height: 30px; border-radius: 50%; overflow: hidden; background: var(--surface-2); display: grid; place-items: center; font-weight: 700; flex: none; }
	.ph img { width: 100%; height: 100%; object-fit: cover; }
</style>
