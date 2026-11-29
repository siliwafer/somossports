<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { AUTO_FIELDS, isAuto, parseDoc } from '#lib/formdoc.ts';
	import type { FormField } from '#lib/types.ts';

	/**
	 * A form's text with its fields in place: what's been filled in reads as part of the
	 * sentence; what hasn't shows the field's name. Tapping a field calls onpick.
	 */
	let {
		body,
		fields,
		values = {},
		onpick
	}: { body: string | null; fields: FormField[]; values?: Record<string, string>; onpick?: (id: string) => void } = $props();

	const blocks = $derived(parseDoc(body, fields));
	const label = (id: string) => (isAuto(id) ? tr(AUTO_FIELDS.find((a) => a.id === id)!.label) : (fields.find((f) => f.id === id)?.label ?? id));
</script>

<!-- One line on purpose: whitespace here would show up between an answer and the comma after it. -->
{#snippet parts(ps: ReturnType<typeof parseDoc>[number]['parts'])}{#each ps as p, i (i)}{#if 'text' in p}{p.text}{:else if values[p.field]}<button type="button" class="fill" onclick={() => onpick?.(p.field)} disabled={!onpick || isAuto(p.field)}>{values[p.field]}</button>{:else}<button type="button" class="blank" onclick={() => onpick?.(p.field)} disabled={!onpick || isAuto(p.field)}>{label(p.field)}</button>{/if}{/each}{/snippet}

<div class="doc">
	{#each blocks as b, i (i)}
		{#if b.kind === 'h'}<h3>{@render parts(b.parts)}</h3>
		{:else if b.kind === 'li'}<p class="li">{@render parts(b.parts)}</p>
		{:else}<p>{@render parts(b.parts)}</p>{/if}
	{/each}
</div>

<style>
	.doc { font-size: 1rem; line-height: 1.7; }
	.doc p { margin: 0 0 .8em; }
	.doc h3 { margin: .6em 0 .3em; font-size: 1.05rem; }
	.doc .li { padding-left: 1.2em; position: relative; margin-bottom: .3em; }
	.doc .li::before { content: '•'; position: absolute; left: .2em; }
	button.fill, button.blank {
		all: unset;
		display: inline;
		padding: 0 .15em;
		border-radius: 3px;
		box-decoration-break: clone;
		-webkit-box-decoration-break: clone;
	}
	button.fill { font-weight: 700; background: var(--brand-soft); border-bottom: 1.5px solid var(--primary); }
	button.blank { color: var(--muted); border: 1px dashed var(--faint); font-size: .92em; }
	button.fill:not(:disabled), button.blank:not(:disabled) { cursor: pointer; }
	button.blank:not(:disabled):hover { border-color: var(--primary); color: var(--text); }
</style>
