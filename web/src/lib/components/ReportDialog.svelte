<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { api, errorText } from '#lib/client/api.ts';

	/**
	 * Report someone or something. A message goes to the people responsible for the conversation
	 * (and Somos Sports); everything else goes to Somos Sports. The person reported never learns who reported them.
	 * With `button`, it shows its own Report button; otherwise open it with `bind:open`.
	 */
	let {
		targetKind,
		targetId,
		name = '',
		open = $bindable(false),
		button = true
	}: { targetKind: 'user' | 'team' | 'club' | 'org' | 'post' | 'clip' | 'ticket_event' | 'stream' | 'message'; targetId: string; name?: string; open?: boolean; button?: boolean } = $props();

	let dialog = $state<HTMLDialogElement | null>(null);
	let category = $state('abuse');
	let reason = $state('');
	let error = $state('');
	let sent = $state(false);
	let busy = $state(false);

	const CATEGORIES = $derived([
		['abuse', tr('Bullying, harassment or threats')],
		['child_safety', tr('A child’s safety')],
		['fraud', tr('Scam or fraud (fake team, money taken)')],
		['impersonation', tr('Pretending to be someone else')],
		['spam', tr('Spam')],
		['other', tr('Something else')]
	]);

	$effect(() => {
		if (open && dialog && !dialog.open) {
			sent = false;
			error = '';
			reason = '';
			dialog.showModal();
		}
		if (!open && dialog?.open) dialog.close();
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			if (targetKind === 'message') await api.post(`/messages/${targetId}/report`, { reason, category });
			else await api.post('/reports', { targetKind, targetId, category, reason });
			sent = true;
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
</script>

{#if button}<button class="small ghost" onclick={() => (open = true)}>{tr('Report')}</button>{/if}

<dialog bind:this={dialog} onclose={() => (open = false)} class="report">
	{#if sent}
		<div class="stack">
			<h3>{tr('Thanks for telling us')}</h3>
			<p class="small">{targetKind === 'message' ? tr('The people responsible for this conversation and Somos Sports will look at it.') : tr('Somos Sports will look at it.')} {tr('They won’t be told who reported them.')}</p>
			{#if category === 'child_safety'}<p class="small">{tr('If a child is in danger right now, call 911.')}</p>{/if}
			<div><button class="primary small" onclick={() => (open = false)}>{tr('Done')}</button></div>
		</div>
	{:else}
		<form class="stack" onsubmit={submit}>
			<h3>{name ? tr('Report {0}', [name]) : tr('Report')}</h3>
			<label class="field">{tr('What’s wrong?')}
				<select bind:value={category}>{#each CATEGORIES as [v, label] (v)}<option value={v}>{label}</option>{/each}</select>
			</label>
			<label class="field">{tr('Tell us what happened')} <textarea rows="4" bind:value={reason} required maxlength="1000"></textarea></label>
			{#if error}<div class="error-box">{error}</div>{/if}
			<div class="row"><button class="primary small" disabled={busy}>{tr('Send report')}</button><button type="button" class="small ghost" onclick={() => (open = false)}>{tr('Cancel')}</button></div>
		</form>
	{/if}
</dialog>

<style>
	dialog.report { border: 1px solid var(--border); border-radius: var(--radius-sm, 12px); background: var(--surface); color: var(--text); padding: 20px; width: min(460px, calc(100vw - 32px)); }
	dialog.report::backdrop { background: rgb(0 0 0 / 0.45); }
</style>
