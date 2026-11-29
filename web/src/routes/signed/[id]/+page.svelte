<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';
	import type { SignatureCheck } from '#lib/types.ts';

	// The link printed on a signed copy: is it real and unchanged? Shows no names or answers.
	let check = $state<SignatureCheck | null>(null);
	let error = $state('');
	onMount(async () => {
		try {
			check = await api.get<SignatureCheck>(`/public/signatures/${page.params.id}?c=${encodeURIComponent(page.url.searchParams.get('c') ?? '')}`);
		} catch (e) {
			error = errorText(e);
		}
	});
	const when = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'long', timeStyle: 'short' });
</script>

<svelte:head><title>{tr("Check a signed form · Somos Sports")}</title></svelte:head>

<AuthFrame title={check ? (check.intact ? tr("This signed form is genuine") : tr("This record doesn’t match its seal")) : error ? tr("Not found") : tr("Checking…")}>
	{#if error}<p>{error}</p>{/if}
	{#if check}
		<dl>
			<dt>{tr("Form")}</dt><dd>{check.title}</dd>
			<dt>{tr("From")}</dt><dd>{check.from}</dd>
			<dt>{tr("Signed")}</dt><dd>{when(check.signedAt)}</dd>
			<dt>{tr("Record")}</dt><dd>#{check.record}</dd>
			<dt>{tr("Timestamp")}</dt><dd>{check.timestamp ? tr("{0}, by {1}", [when(check.timestamp.time), check.timestamp.authority]) : tr("Waiting for the timestamp authority")}</dd>
		</dl>
		<p class="small muted">{check.intact ? tr("Somos Sports still has this record exactly as it was signed. Compare the details with your copy.") : tr("The record changed after it was signed. Contact Somos Sports support.")}</p>
	{/if}
</AuthFrame>

<style>
	dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; margin: 0 0 12px; }
	dt { color: var(--muted); }
	dd { margin: 0; }
</style>
