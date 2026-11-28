<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { dateTime } from '#lib/format.ts';

	let { data } = $props();
</script>

<svelte:head><title>{tr('Scan tickets · Somos Sports')}</title></svelte:head>

<div class="stack" style="gap:16px">
	<div class="page-head"><h1>{tr('Scan tickets')}</h1></div>
	{#each data.events as e (e.id)}
		<a class="card pad stack item" href="/ticket-events/{e.id}/scan">
			<span class="kick">{e.orgName}</span>
			<span class="bold">{e.title}</span>
			<span class="small muted">{dateTime(e.startsAt)} · {e.venueName}</span>
			<span class="small">{tr('{0} of {1} in', [e.checkedIn.toLocaleString(), e.sold.toLocaleString()])}</span>
		</a>
	{:else}
		<p class="muted">{tr('No events to scan for. Ticket staff and scanners see their organization’s events here.')}</p>
	{/each}
</div>

<style>
	.item { gap: 2px; color: inherit; text-decoration: none; }
	.item:hover { border-color: var(--rule); }
	.kick { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.75rem; color: var(--accent); }
</style>
