<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { dateTime } from '#lib/format.ts';
	import { money } from '#lib/money.ts';

	let { data } = $props();
	const STATUS: Record<string, string> = { paid: 'Paid', pending: 'Paying now', refunded: 'Refunded' };
</script>

<svelte:head><title>{tr('Tickets · Somos Sports')}</title></svelte:head>

<div class="stack" style="gap:18px">
	<div class="page-head"><h1>{tr('Tickets')}</h1></div>
	{#if data.orders.length}
		<section class="stack">
			<h2>{tr('Your tickets')}</h2>
			{#each data.orders as o (o.id)}
				<a class="card pad stack item" href="/t/{o.code}/order/{o.id}">
					<span class="row"><span class="bold grow">{o.eventTitle}</span>{#if o.status !== 'paid'}<span class="badge">{tr(STATUS[o.status] ?? o.status)}</span>{/if}</span>
					<span class="small muted">{dateTime(o.startsAt)} · {o.venueName}</span>
					<span class="small">{(o.items.length === 1 ? tr('1 ticket') : tr('{0} tickets', [o.items.length]))} · {money(o.totalCents)}</span>
				</a>
			{/each}
		</section>
	{/if}
	<section class="stack">
		<h2>{tr('On sale')}</h2>
		{#each data.onSale as e (e.id)}
			<a class="card pad stack item" href="/t/{e.code}">
				<span class="kick">{e.orgName}</span>
				<span class="bold">{e.title}</span>
				<span class="small muted">{dateTime(e.startsAt)} · {e.venueName}</span>
			</a>
		{:else}
			<p class="muted">{tr('No tickets on sale right now.')}</p>
		{/each}
	</section>
</div>

<style>
	.item { gap: 2px; color: inherit; text-decoration: none; }
	.item:hover { border-color: var(--rule); }
	.kick { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.75rem; color: var(--accent); }
</style>
