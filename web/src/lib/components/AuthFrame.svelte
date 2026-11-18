<script lang="ts">
	import type { Snippet } from 'svelte';
	let { title, subtitle = '', children }: { title: string; subtitle?: string; children: Snippet } = $props();
</script>

<div class="frame">
	<div class="card pad box">
		<div class="row" style="gap:10px; margin-bottom:18px">
			<img src="/favicon.svg" alt="" width="34" height="34" />
			<span class="bold" style="font-size:1.15rem">TeamLedger</span>
		</div>
		<h1>{title}</h1>
		{#if subtitle}<p class="muted" style="margin:6px 0 20px">{subtitle}</p>{/if}
		{@render children()}
	</div>
</div>

<style>
	.frame { min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; background: radial-gradient(1200px 500px at 50% -10%, var(--brand-soft), transparent); }
	.box { width: 100%; max-width: 420px; padding: 28px; }
</style>
