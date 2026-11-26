<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import Icon from './Icon.svelte';
	import ShareLinks from './ShareLinks.svelte';
	import type { PlayerProfile } from '#lib/types.ts';

	let { playerId, color = 'var(--accent)' }: { playerId: string; color?: string } = $props();

	let p = $state<PlayerProfile | null>(null);
	let form = $state({ email: '', phone: '', school: '', gradDate: '', gpa: '', instagram: '' });
	let shared = $state<string[]>([]);
	let jerseys = $state<Record<string, string>>({});
	let error = $state('');
	let saved = $state(false);
	let busy = $state(false);

	function fill(x: PlayerProfile) {
		p = x;
		form = { email: x.email ?? '', phone: x.phone ?? '', school: x.school ?? '', gradDate: x.gradDate?.slice(0, 7) ?? '', gpa: x.gpa?.toFixed(2) ?? '', instagram: x.instagram ? `@${x.instagram}` : '' };
		shared = x.teams.filter((t) => t.shared).map((t) => t.id);
		jerseys = Object.fromEntries(x.teams.map((t) => [t.id, t.jersey ?? '']));
	}

	$effect(() => {
		api.get<PlayerProfile>(`/players/${playerId}/profile`).then(fill, (e) => (error = errorText(e)));
	});

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		busy = true;
		try {
			fill(await api.patch<PlayerProfile>(`/players/${playerId}/profile`, { ...form, gpa: form.gpa || null, sharedTeamIds: shared, jerseys }));
			saved = true;
			setTimeout(() => (saved = false), 2000);
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}

	/** Shrinks the photo to 512px on the longest side and sends it as JPEG. */
	async function pick(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		error = '';
		try {
			const bitmap = await createImageBitmap(file);
			const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
			const canvas = document.createElement('canvas');
			canvas.width = Math.round(bitmap.width * scale);
			canvas.height = Math.round(bitmap.height * scale);
			canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			fill(await api.put<PlayerProfile>(`/players/${playerId}/photo`, { photo: canvas.toDataURL('image/jpeg', 0.82) }));
		} catch (err) {
			error = errorText(err);
		}
	}
	const removePhoto = async () => p && fill(await api.del<PlayerProfile>(`/players/${playerId}/photo`));
	const toggle = (id: string) => (shared = shared.includes(id) ? shared.filter((x) => x !== id) : [...shared, id]);
</script>

{#if p}
	<form class="stack profile" onsubmit={save}>
		<div class="row lock small muted"><Icon name="lock" size={14} /> {tr("Private. Only you, your family, and the coaches of teams you pick below can see this.")}</div>
		<div class="row top">
			<div class="photo" style="--c:{color}">
				{#if p.photoUrl}<img src={p.photoUrl} alt="{p.firstName}" />{:else}<span>{p.firstName[0]}{p.lastName[0]}</span>{/if}
			</div>
			{#if p.canEdit}
				<div class="stack" style="gap:6px">
					<label class="btn small">{p.photoUrl ? tr("Change photo") : tr("Add a photo")}<input type="file" accept="image/*" hidden onchange={pick} /></label>
					{#if p.photoUrl}<button type="button" class="small ghost danger" onclick={removePhoto}>{tr("Remove photo")}</button>{/if}
				</div>
			{/if}
		</div>
		<div class="grid">
			<label class="field">{tr("Email")} <input type="email" bind:value={form.email} disabled={!p.canEdit} placeholder={tr("name@example.com")} /></label>
			<label class="field">{tr("Phone")} <input type="tel" bind:value={form.phone} disabled={!p.canEdit} /></label>
			<label class="field">{tr("School")} <input bind:value={form.school} disabled={!p.canEdit} /></label>
			<label class="field">{tr("Graduation")} <input type="month" bind:value={form.gradDate} disabled={!p.canEdit} /></label>
			<label class="field">{tr("GPA")} <input inputmode="decimal" bind:value={form.gpa} disabled={!p.canEdit} placeholder="3.50" /></label>
			<label class="field">{tr("Instagram (optional)")} <input bind:value={form.instagram} disabled={!p.canEdit} placeholder="@username" autocapitalize="off" autocomplete="off" spellcheck="false" /></label>
		</div>
		{#if p.teams.length}
			<div class="stack" style="gap:6px">
				<span class="section-title">{tr("Jersey numbers")}</span>
				<div class="jerseys">
					{#each p.teams as t (t.id)}
						<label class="row jersey"><span class="dot" style="background:{t.color}"></span><span class="grow">{t.name}</span>
							<input class="num" bind:value={jerseys[t.id]} maxlength="10" inputmode="numeric" placeholder="#" disabled={!p.canEdit} aria-label={tr("Jersey number on {0}", [t.name])} /></label>
					{/each}
				</div>
				<p class="tiny faint">{tr("Shown on each team’s roster. The coach can change it too.")}</p>
			</div>
		{/if}
		{#if p.teams.length}
			<div class="stack" style="gap:6px">
				<span class="section-title">{tr("Share with")}</span>
				<div class="row wrap">
					{#each p.teams as t (t.id)}
						<button type="button" class="chip" class:sel={shared.includes(t.id)} disabled={!p.canEdit} onclick={() => toggle(t.id)}>
							<span class="dot" style="background:{t.color}"></span>{t.name}{shared.includes(t.id) ? ' ✓' : ''}
						</button>
					{/each}
				</div>
				<p class="tiny faint">{tr("Shared teams’ coaches and managers see these details and can include them on roster sheets. Teammates and other families never do.")}</p>
			</div>
		{/if}
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if p.canEdit}<div class="row"><button class="primary small" disabled={busy}>{saved ? tr("Saved") : tr("Save details")}</button></div>{/if}
	</form>
	{#if p.canEdit && p.teams.length}<div style="margin-top:16px"><ShareLinks {playerId} firstName={p.firstName} /></div>{/if}
{:else if error}
	<div class="error-box">{error}</div>
{/if}

<style>
	.jerseys { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 6px 14px; }
	.jersey { gap: 8px; }
	.jersey .num { width: 64px; text-align: center; }
	.profile { gap: 12px; }
	.lock { gap: 6px; }
	.top { gap: 14px; align-items: center; }
	.photo { width: 72px; height: 72px; border-radius: 50%; overflow: hidden; background: var(--c); color: white; display: grid; place-items: center; font-weight: 700; font-size: 1.4rem; flex: none; }
	.photo img { width: 100%; height: 100%; object-fit: cover; }
	.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
</style>
