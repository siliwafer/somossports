<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	let { size = 30, wordmark = true }: { size?: number; wordmark?: boolean } = $props();
</script>

<span class="logo">
	<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
		<rect width="64" height="64" rx="12" fill="#2745ef" />
		<path d="M17 12v42" stroke="#ffffff" stroke-width="4" stroke-linecap="round" />
		<path d="M19 15l31 9.5L19 34z" fill="#ffffff" />
		<path d="M19 15l9 2.8V31.3L19 34z" fill="#0a0d15" />
		<circle cx="17" cy="11" r="3.5" fill="#0a0d15" />
	</svg>
	{#if wordmark}<span class="word">Team<b>Ledger</b></span>{/if}
</span>

<style>
	.logo { display: inline-flex; align-items: center; gap: 10px; }
	.word { font-family: var(--display); font-size: 1.5em; font-weight: 800; font-style: italic; text-transform: uppercase; letter-spacing: 0; line-height: 1; }
	.word b { color: #8296ff; font-weight: 800; }
</style>
