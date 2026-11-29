<script lang="ts">
	import { page } from '$app/state';

	/** The Somos Sports staff console (staff-only, English). Every page loads from /api/v1/ops, which answers 404 to anyone else. */
	let { data, children } = $props();
	const tabs = [
		{ href: '/ops', label: 'Home' },
		{ href: '/ops/accounts', label: 'Accounts' },
		{ href: '/ops/moderation', label: 'Moderation' },
		{ href: '/ops/trust', label: 'Orgs & teams' },
		{ href: '/ops/disputes', label: 'Disputes' },
		{ href: '/ops/payouts', label: 'Payouts' },
		{ href: '/ops/streams', label: 'Livestreams' },
		{ href: '/ops/imports', label: 'Imports' },
		{ href: '/ops/venues', label: 'Venues' },
		{ href: '/ops/supplies', label: 'Supplies' },
		{ href: '/ops/consent', label: 'Consent' },
		{ href: '/ops/staff', label: 'Staff' }
	];
	const on = (href: string) => (href === '/ops' ? page.url.pathname === '/ops' : page.url.pathname.startsWith(href));
</script>

{#if data.ops}
	<div class="ops">
		<nav class="opsnav" aria-label="Staff console">
			{#each tabs as t (t.href)}<a href={t.href} class:on={on(t.href)}>{t.label}</a>{/each}
		</nav>
		{@render children()}
	</div>
{:else}
	<div class="empty">Not found</div>
{/if}

<style>
	.ops { display: flex; flex-direction: column; gap: 18px; max-width: 1180px; }
	.opsnav { display: flex; gap: 4px; flex-wrap: wrap; border-bottom: 1px solid var(--border); padding-bottom: 8px; }
	.opsnav a { padding: 6px 10px; border-radius: 8px; color: var(--muted); font-size: .92rem; font-weight: 600; }
	.opsnav a:hover { background: var(--surface-2); text-decoration: none; color: var(--text); }
	.opsnav a.on { background: var(--brand-soft); color: var(--brand-text); }
	.ops :global(table) { width: 100%; border-collapse: collapse; font-size: .9rem; }
	.ops :global(th) { text-align: left; font-weight: 600; color: var(--muted); font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; padding: 8px 10px; border-bottom: 1px solid var(--border); }
	.ops :global(td) { padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
	.ops :global(tr:last-child td) { border-bottom: none; }
	.ops :global(td.r), .ops :global(th.r) { text-align: right; }
	.ops :global(.tablewrap) { overflow-x: auto; }
	.ops :global(.kv) { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; font-size: .92rem; }
	.ops :global(.kv dt) { color: var(--muted); }
	.ops :global(.kv dd) { margin: 0; min-width: 0; overflow-wrap: anywhere; }
	.ops :global(.tiles) { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
	.ops :global(.tile) { display: flex; flex-direction: column; gap: 2px; padding: 14px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); }
	.ops :global(a.tile:hover) { text-decoration: none; border-color: var(--brand); }
	.ops :global(.tile .n) { font-family: var(--display); font-weight: 800; font-size: 1.9rem; line-height: 1; font-variant-numeric: tabular-nums; }
	.ops :global(.tile.alert) { border-color: var(--danger); }
	.ops :global(.tile.alert .n) { color: var(--danger); }
	.ops :global(h1) { font-size: 2rem; }
	.ops :global(pre.detail) { margin: 0; font-size: .78rem; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--muted); }
</style>
