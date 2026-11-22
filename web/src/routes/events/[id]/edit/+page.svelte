<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import EventForm from '#lib/components/EventForm.svelte';

	let { data } = $props();
	let error = $state('');
	let busy = $state(false);

	async function save(_teamId: string, body: Record<string, unknown>) {
		busy = true;
		error = '';
		try {
			await api.patch(`/events/${data.event.id}`, body);
			goto(`/events/${data.event.id}`);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack" style="max-width:640px">
	<a href="/events/{data.event.id}" class="back">{tr("← Back")}</a>
	<h1>{tr("Edit event")}</h1>
	{#if error}<div class="error-box">{error}</div>{/if}
	<EventForm teams={data.teams} initial={data.event} {busy} onsubmit={save} />
</div>
