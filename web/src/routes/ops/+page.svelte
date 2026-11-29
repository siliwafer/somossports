<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';

	type Home = {
		role: string;
		queues: Record<string, number>;
		health: Record<string, number> & { ai: { month: number; monthlyCap: number } | null };
		recentFailedEmails: { to_email: string; subject: string; error: string | null; created_at: string }[];
	};
	let data = $state<Home | null>(null);
	let error = $state('');
	let q = $state('');

	onMount(async () => {
		try {
			data = await api.get<Home>('/ops/home');
		} catch (e) {
			error = errorText(e);
		}
	});
	const money = (c: number) => `$${(c / 100).toFixed(2)}`;
</script>

<svelte:head><title>Staff console · Somos Sports</title></svelte:head>

<div class="page-head">
	<div><span class="small muted">Somos Sports staff{data ? ` · ${data.role}` : ''}</span><h1>Staff console</h1></div>
</div>
<form class="row" onsubmit={(e) => (e.preventDefault(), goto(`/ops/accounts?q=${encodeURIComponent(q)}`))}>
	<input bind:value={q} placeholder="Find an account: email, name, phone, player, order, Stripe id…" aria-label="Search" />
	<button class="primary">Search</button>
</form>
{#if error}<div class="error-box">{error}</div>{/if}
{#if data}
	<section class="stack">
		<h2>Waiting</h2>
		<div class="tiles">
			<a class="tile" class:alert={data.queues.urgentReports > 0} href="/ops/moderation"><span class="n">{data.queues.reports}</span><span>Open reports</span>{#if data.queues.urgentReports}<span class="small">{data.queues.urgentReports} child safety or fraud</span>{/if}</a>
			<a class="tile" class:alert={data.queues.disputes > 0} href="/ops/disputes"><span class="n">{data.queues.disputes}</span><span>Open disputes</span></a>
			<a class="tile" class:alert={data.queues.payoutFailures > 0} href="/ops/payouts"><span class="n">{data.queues.payoutFailures}</span><span>Failed payouts</span></a>
			<a class="tile" href="/ops/imports"><span class="n">{data.queues.imports}</span><span>Imports to process</span></a>
			<a class="tile" href="/ops/trust"><span class="n">{data.queues.frozen}</span><span>Frozen</span><span class="small muted">{data.queues.watched} on watch</span></a>
			<a class="tile" href="/ops/consent"><span class="n">{data.queues.consent}</span><span>Consent waiting</span></a>
			<div class="tile"><span class="n">{data.queues.suspended}</span><span>Suspended accounts</span></div>
			<a class="tile" href="/ops/streams"><span class="n">{data.queues.liveStreams}</span><span>Live now</span></a>
		</div>
	</section>
	<section class="stack">
		<h2>Last 24 hours</h2>
		<div class="tiles">
			<div class="tile"><span class="n">{data.health.signups24h}</span><span>Sign-ups</span></div>
			<div class="tile"><span class="n">{data.health.emailSent24h}</span><span>Emails sent</span></div>
			<div class="tile" class:alert={data.health.emailFailed24h > 0}><span class="n">{data.health.emailFailed24h}</span><span>Emails failed</span></div>
			<div class="tile" class:alert={data.health.pushBacklog > 100}><span class="n">{data.health.pushBacklog}</span><span>Pushes queued</span><span class="small muted">{data.health.pushFailed24h} failed</span></div>
			<div class="tile"><span class="n">{data.health.failedSignIns24h}</span><span>Failed sign-ins</span><span class="small muted">{data.health.rateLimited} rate-limit counters</span></div>
			{#if data.health.ai}<div class="tile"><span class="n">{money(data.health.ai.month)}</span><span>AI reading this month</span><span class="small muted">cap {money(data.health.ai.monthlyCap)}</span></div>{/if}
		</div>
	</section>
	{#if data.recentFailedEmails.length}
		<section class="card stack pad">
			<h3>Emails that failed</h3>
			<div class="tablewrap"><table>
				<thead><tr><th>To</th><th>Subject</th><th>Error</th><th>When</th></tr></thead>
				<tbody>{#each data.recentFailedEmails as e, i (i)}<tr><td>{e.to_email}</td><td>{e.subject}</td><td class="small muted">{e.error}</td><td class="small muted">{ago(e.created_at)}</td></tr>{/each}</tbody>
			</table></div>
		</section>
	{/if}
{/if}
