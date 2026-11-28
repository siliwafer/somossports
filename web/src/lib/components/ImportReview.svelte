<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import Icon from '#lib/components/Icon.svelte';
	import type { ImportFile, ImportProject, ImportProposal, RosterRow, ScheduleRow } from '#lib/types.ts';

	/** Check, fix and apply what was read out of one file: a roster, a schedule or a form. */
	let { file, project, onchange }: { file: ImportFile; project: ImportProject; onchange: (p: ImportProject) => void } = $props();

	// A working copy to edit; saved on demand and sent with Apply. (The parent re-creates this per file.)
	let draft = $state<ImportProposal>(untrack(() => structuredClone($state.snapshot(file.proposal) as ImportProposal)));
	let teamId = $state(untrack(() => project.targets.teams[0]?.id ?? ''));
	let leagueId = $state(untrack(() => project.targets.leagues[0]?.id ?? ''));
	let invite = $state(true);
	let error = $state('');
	let busy = $state(false);
	let dirty = $state(false);

	const blankRow = (): RosterRow => ({ firstName: '', lastName: '', birthdate: null, jersey: null, position: null, guardianName: null, guardianEmail: null, guardianPhone: null });
	const blankEvent = (): ScheduleRow => ({ type: 'game', title: null, opponent: null, homeAway: null, date: '', start: '', end: null, locationName: null, address: null, notes: null });
	const nn = (v: string) => (v.trim() ? v.trim() : null);

	/** What's wrong with the rows, before the server says so. */
	const problems = $derived.by(() => {
		if (draft.kind === 'roster') {
			const noDob = draft.rows.filter((r) => r.firstName && !r.birthdate).length;
			return noDob ? [tr("Missing birthdates: {0}", [noDob])] : [];
		}
		if (draft.kind === 'schedule') {
			const bad = draft.events.filter((e) => !e.date || !e.start).length;
			return bad ? [tr("Missing dates or start times: {0}", [bad])] : [];
		}
		return !draft.form.title ? [tr("Give the form a title")] : [];
	});
	const count = $derived(draft.kind === 'roster' ? draft.rows.length : draft.kind === 'schedule' ? draft.events.length : draft.form.fields.length);

	function cleaned(): ImportProposal {
		if (draft.kind === 'roster') return { ...draft, rows: draft.rows.filter((r) => r.firstName.trim()) };
		if (draft.kind === 'schedule') return { ...draft, events: draft.events.filter((e) => e.date) };
		return { ...draft, form: { ...draft.form, fields: draft.form.fields.filter((f) => f.label.trim()) } };
	}

	async function save() {
		error = '';
		busy = true;
		try {
			onchange(await api.patch<ImportProject>(`/imports/files/${file.id}`, { proposal: cleaned() }));
			dirty = false;
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	async function apply() {
		error = '';
		busy = true;
		try {
			onchange(await api.post<ImportProject>(`/imports/files/${file.id}/apply`, { proposal: cleaned(), teamId: teamId || undefined, leagueId: draft.kind === 'form' && !teamId ? leagueId : undefined, invite }));
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	const edit = () => (dirty = true);
	const typeLabel = { game: tr("Game"), practice: tr("Practice"), tournament: tr("Tournament"), expo: tr("Expo"), event: tr("Event") };
</script>

<div class="review stack" oninput={edit} onchange={edit}>
	{#if draft.warnings?.length}
		<ul class="warnings small">{#each draft.warnings as w, i (i)}<li><Icon name="alert" size={14} /> {w}</li>{/each}</ul>
	{/if}

	{#if draft.kind === 'roster'}
		<div class="scroll">
			<table>
				<thead><tr><th>{tr("First name")}</th><th>{tr("Last name")}</th><th>{tr("Birthdate")}</th><th>#</th><th>{tr("Position")}</th><th>{tr("Parent or guardian")}</th><th>{tr("Email")}</th><th>{tr("Phone")}</th><th></th></tr></thead>
				<tbody>
					{#each draft.rows as r, i (i)}
						<tr>
							<td><input bind:value={r.firstName} aria-label={tr("First name")} /></td>
							<td><input bind:value={r.lastName} aria-label={tr("Last name")} /></td>
							<td><input type="date" class:missing={r.firstName && !r.birthdate} value={r.birthdate ?? ''} oninput={(e) => (r.birthdate = nn(e.currentTarget.value))} aria-label={tr("Birthdate")} /></td>
							<td><input class="narrow" value={r.jersey ?? ''} oninput={(e) => (r.jersey = nn(e.currentTarget.value))} aria-label={tr("Jersey")} /></td>
							<td><input value={r.position ?? ''} oninput={(e) => (r.position = nn(e.currentTarget.value))} aria-label={tr("Position")} /></td>
							<td><input value={r.guardianName ?? ''} oninput={(e) => (r.guardianName = nn(e.currentTarget.value))} aria-label={tr("Parent or guardian")} /></td>
							<td><input type="email" value={r.guardianEmail ?? ''} oninput={(e) => (r.guardianEmail = nn(e.currentTarget.value))} aria-label={tr("Email")} /></td>
							<td><input type="tel" value={r.guardianPhone ?? ''} oninput={(e) => (r.guardianPhone = nn(e.currentTarget.value))} aria-label={tr("Phone")} /></td>
							<td><button class="icon ghost" aria-label={tr("Remove row")} onclick={() => { draft.kind === 'roster' && draft.rows.splice(i, 1); dirty = true; }}><Icon name="x" size={14} /></button></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<button class="small ghost add" onclick={() => { draft.kind === 'roster' && draft.rows.push(blankRow()); dirty = true; }}><Icon name="plus" size={14} /> {tr("Add a player")}</button>
	{:else if draft.kind === 'schedule'}
		<div class="scroll">
			<table>
				<thead><tr><th>{tr("Type")}</th><th>{tr("Date")}</th><th>{tr("Start")}</th><th>{tr("End")}</th><th>{tr("Opponent")}</th><th>{tr("Home or away")}</th><th>{tr("Location")}</th><th>{tr("Title")}</th><th></th></tr></thead>
				<tbody>
					{#each draft.events as e, i (i)}
						<tr>
							<td><select bind:value={e.type} aria-label={tr("Type")}>{#each Object.entries(typeLabel) as [k, label] (k)}<option value={k}>{label}</option>{/each}</select></td>
							<td><input type="date" class:missing={!e.date} bind:value={e.date} aria-label={tr("Date")} /></td>
							<td><input type="time" class:missing={!e.start} bind:value={e.start} aria-label={tr("Start")} /></td>
							<td><input type="time" value={e.end ?? ''} oninput={(x) => (e.end = nn(x.currentTarget.value))} aria-label={tr("End")} /></td>
							<td><input value={e.opponent ?? ''} oninput={(x) => (e.opponent = nn(x.currentTarget.value))} aria-label={tr("Opponent")} /></td>
							<td>
								<select value={e.homeAway ?? ''} onchange={(x) => (e.homeAway = (x.currentTarget.value || null) as ScheduleRow['homeAway'])} aria-label={tr("Home or away")}>
									<option value="">–</option><option value="home">{tr("Home")}</option><option value="away">{tr("Away")}</option><option value="neutral">{tr("Neutral")}</option>
								</select>
							</td>
							<td><input value={e.locationName ?? ''} oninput={(x) => (e.locationName = nn(x.currentTarget.value))} aria-label={tr("Location")} /></td>
							<td><input value={e.title ?? ''} oninput={(x) => (e.title = nn(x.currentTarget.value))} aria-label={tr("Title")} /></td>
							<td><button class="icon ghost" aria-label={tr("Remove row")} onclick={() => { draft.kind === 'schedule' && draft.events.splice(i, 1); dirty = true; }}><Icon name="x" size={14} /></button></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<button class="small ghost add" onclick={() => { draft.kind === 'schedule' && draft.events.push(blankEvent()); dirty = true; }}><Icon name="plus" size={14} /> {tr("Add an event")}</button>
		<p class="tiny muted">{tr("Times are in the team’s local time.")}</p>
	{:else}
		<label class="field">{tr("Form title")} <input bind:value={draft.form.title} placeholder={tr("Medical information")} /></label>
		<label class="field">{tr("Text families read and agree to (optional)")}
			<textarea rows="4" value={draft.form.body ?? ''} oninput={(e) => draft.kind === 'form' && (draft.form.body = e.currentTarget.value || null)}></textarea>
		</label>
		<div class="stack fields">
			<span class="small bold">{tr("Questions")}</span>
			{#each draft.form.fields as f, i (i)}
				<div class="row wrap q">
					<input class="grow" bind:value={f.label} placeholder={tr("Question")} aria-label={tr("Question")} />
					<select bind:value={f.type} aria-label={tr("Answer type")}>
						<option value="text">{tr("Short answer")}</option><option value="longtext">{tr("Long answer")}</option><option value="yesno">{tr("Yes or no")}</option><option value="date">{tr("Date")}</option>
					</select>
					<label class="row small"><input type="checkbox" bind:checked={f.required} style="width:auto" /> {tr("Required")}</label>
					<button class="icon ghost" aria-label={tr("Remove question")} onclick={() => { draft.kind === 'form' && draft.form.fields.splice(i, 1); dirty = true; }}><Icon name="x" size={14} /></button>
				</div>
			{/each}
			<button class="small ghost add" onclick={() => { draft.kind === 'form' && draft.form.fields.push({ label: '', type: 'text', required: false }); dirty = true; }}><Icon name="plus" size={14} /> {tr("Add a question")}</button>
		</div>
	{/if}

	{#if error}<div class="error-box">{error}</div>{/if}
	{#if problems.length}<p class="small warn-text">{problems.join(' · ')}</p>{/if}

	<div class="row wrap actions">
		{#if draft.kind === 'form'}
			{#if project.targets.teams.length + project.targets.leagues.length > 1}
				<label class="field inline">{tr("For")}
					<select value={teamId ? `t:${teamId}` : `l:${leagueId}`} onchange={(e) => { const v = e.currentTarget.value; teamId = v.startsWith('t:') ? v.slice(2) : ''; leagueId = v.startsWith('l:') ? v.slice(2) : ''; }}>
						{#each project.targets.teams as t (t.id)}<option value="t:{t.id}">{t.name}</option>{/each}
						{#each project.targets.leagues as l (l.id)}<option value="l:{l.id}">{l.name}</option>{/each}
					</select>
				</label>
			{/if}
		{:else if project.targets.teams.length > 1}
			<label class="field inline">{tr("Team")}
				<select bind:value={teamId}>{#each project.targets.teams as t (t.id)}<option value={t.id}>{t.name}</option>{/each}</select>
			</label>
		{:else if !project.targets.teams.length}
			<p class="small muted">{tr("Rosters and schedules go on a team. Send this to the Somos Sports team and we’ll put it in the right place.")}</p>
		{/if}
		{#if draft.kind === 'roster'}<label class="row small"><input type="checkbox" bind:checked={invite} style="width:auto" /> {tr("Email each family a link to set up their login")}</label>{/if}
		<span class="grow"></span>
		{#if dirty}<button class="small" onclick={save} disabled={busy}>{tr("Save changes")}</button>{/if}
		<button class="primary small" onclick={apply} disabled={busy || !count || problems.length > 0 || (draft.kind !== 'form' && !project.targets.teams.length)}>
			{busy ? tr("Working…") : draft.kind === 'roster' ? tr("Add {0} players", [count]) : draft.kind === 'schedule' ? tr("Add {0} events", [count]) : tr("Create the form")}
		</button>
	</div>
</div>

<style>
	.scroll { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--radius-sm); }
	table { border-collapse: collapse; width: 100%; font-size: .88rem; }
	th { text-align: left; font-weight: 600; color: var(--muted); padding: 6px 8px; background: var(--surface-2); white-space: nowrap; }
	td { padding: 2px 4px; border-top: 1px solid var(--border); }
	td input, td select { min-width: 110px; padding: 5px 7px; min-height: 0; font-size: .88rem; }
	td input.narrow { min-width: 48px; width: 56px; }
	input.missing { border-color: var(--warn); background: var(--warn-soft); }
	.add { align-self: flex-start; }
	.warnings { margin: 0; padding: 8px 12px; list-style: none; background: var(--warn-soft); color: var(--warn); border-radius: var(--radius-sm); display: flex; flex-direction: column; gap: 4px; }
	.warn-text { color: var(--warn); margin: 0; }
	.actions { gap: 10px; align-items: center; }
	.field.inline { flex-direction: row; align-items: center; gap: 8px; }
	.q select { width: auto; }
	.fields .q input.grow { min-width: 200px; }
</style>
