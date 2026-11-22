<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import EventForm from '#lib/components/EventForm.svelte';
	import type { EventDetail } from '#lib/types.ts';

	let { data } = $props();
	let error = $state('');
	let busy = $state(false);

	async function create(teamId: string, body: Record<string, unknown>) {
		busy = true;
		error = '';
		try {
			const ev = await api.post<EventDetail>(`/teams/${teamId}/events`, body);
			goto(`/events/${ev.id}`);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack" style="max-width:640px">
	<a href="/" class="back">{tr("← Schedule")}</a>
	<h1>{tr("New event")}</h1>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if data.teams.length}
		<EventForm teams={data.teams} teamId={data.teamId} {busy} onsubmit={create} />
	{:else}
		<div class="card empty">{tr("Only coaches and team managers can add events.")} <a href="/teams">{tr("Create a team")}</a></div>
	{/if}
</div>
