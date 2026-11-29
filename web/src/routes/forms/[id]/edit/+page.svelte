<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import FormEditor from '#lib/components/FormEditor.svelte';
	import type { Form } from '#lib/types.ts';

	let form = $state<Form | null>(null);
	let error = $state('');
	onMount(async () => {
		try {
			form = await api.get<Form>(`/forms/${page.params.id}`);
		} catch (e) {
			error = errorText(e);
		}
	});
</script>

<svelte:head><title>{tr("Edit form · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:16px; max-width:1100px">
	<a href="/forms/{page.params.id}" class="back">{tr("← Back")}</a>
	<h1>{tr("Edit form")}</h1>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if form}
		{#if form.editable}<FormEditor {form} />
		{:else}<div class="error-box">{tr("Someone has already signed this form, so its text can’t change. Make a new form instead.")}</div>{/if}
	{/if}
</div>
