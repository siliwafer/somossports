<script lang="ts">
	// The Somos Sports logo from the brand kit: the lockup (the "S" tile, SOMOS over SPORTS), or just
	// the tile. SOMOS takes the text colour, so the same lockup works on dark and light backgrounds.
	import lockupSvg from '#lib/brand/lockup.svg?raw';
	let { size = 30, wordmark = true }: { size?: number; wordmark?: boolean } = $props();
</script>

{#if wordmark}
	<span class="logo" role="img" aria-label="Somos Sports" style="height:{size}px">{@html lockupSvg}</span>
{:else}
	<img class="mark" src="/brand/somos-mark.svg" width={size} height={size} alt="Somos Sports" />
{/if}

<style>
	.logo { display: inline-flex; vertical-align: middle; }
	.logo :global(svg) { height: 100%; width: auto; display: block; }
	.mark { display: inline-block; vertical-align: middle; }
</style>
