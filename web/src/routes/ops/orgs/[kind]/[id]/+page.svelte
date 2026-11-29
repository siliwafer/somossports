<script lang="ts">
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import { dateTime } from '#lib/format.ts';

	/** An organization or team that collects money: its people, payouts, refunds, disputes, reports, trust and history. */
	let d = $state<Record<string, any> | null>(null);
	let error = $state('');
	let note = $state('');
	let trustNote = $state('');
	let busy = $state(false);
	const kind = $derived(page.params.kind!);
	const pid = $derived(page.params.id!);
	const money = (c: number) => `$${(Number(c) / 100).toFixed(2)}`;

	async function load() {
		try {
			d = await api.get(`/ops/payees/${kind}/${pid}`);
			trustNote = d!.trust_note ?? '';
		} catch (e) {
			error = errorText(e);
		}
	}
	$effect(() => {
		pid;
		load();
	});

	async function post(body: Record<string, unknown>, done: string, ask?: string) {
		if (ask && !confirm(ask)) return;
		busy = true;
		error = '';
		try {
			await api.post('/ops/trust', { kind, id: pid, ...body });
			note = done;
			await load();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{d?.name ?? 'Organization'} · Somos Sports staff</title></svelte:head>

<a class="back" href="/ops/trust">← Organizations &amp; teams</a>
{#if error}<div class="error-box">{error}</div>{/if}
{#if note}<div class="ok-box">{note}</div>{/if}
{#if d}
	<div class="page-head">
		<div>
			<span class="small muted">{kind === 'org' ? `Organization${d.city ? ` · ${d.city}` : ''}` : `Team · ${d.sport} · ${d.season}${d.club ? ` · ${d.club}` : ''}`} · since {dateTime(d.created_at)}</span>
			<h1>{d.name}</h1>
			<div class="row wrap">
				<span class="badge" class:danger={d.trust === 'frozen'} class:warn={d.trust === 'watch'}>{d.trust}</span>
				{#if d.verified_at}<span class="badge ok">verified {dateTime(d.verified_at)}</span>{/if}
				<a class="small" href={kind === 'org' ? `/orgs/${d.id}` : `/teams/${d.id}`}>Open in the app</a>
			</div>
		</div>
	</div>

	<section class="card pad stack">
		<h3>Trust</h3>
		<label class="field">Note (staff only) <input bind:value={trustNote} maxlength="500" placeholder="Why it's on watch or frozen" /></label>
		<div class="row wrap">
			{#if d.trust !== 'normal'}<button class="small" disabled={busy} onclick={() => post({ trust: 'normal', note: trustNote }, 'Back to normal. Held payouts go out on the next sweep.')}>Set normal</button>{/if}
			{#if d.trust !== 'watch'}<button class="small" disabled={busy} onclick={() => post({ trust: 'watch', note: trustNote }, 'On watch.')}>Watch</button>{/if}
			{#if d.trust !== 'frozen'}<button class="small danger" disabled={busy} onclick={() => post({ trust: 'frozen', note: trustNote }, 'Frozen.', `Freeze ${d!.name}? Payouts are held and no one can pay them until you unfreeze.`)}>Freeze</button>{/if}
			<button class="small ghost" disabled={busy} onclick={() => post({ verified: !d!.verified_at }, d!.verified_at ? 'No longer verified.' : 'Verified.')}>{d.verified_at ? 'Remove verified' : 'Mark verified'}</button>
		</div>
	</section>

	<div class="grid-2">
		<section class="card pad stack">
			<h3>People</h3>
			{#each d.people as p (p.id + p.role)}<div class="row"><a class="grow" href="/ops/accounts/{p.id}">{p.name}</a><span class="small muted">{p.role}</span></div>{:else}<p class="small muted">Nobody.</p>{/each}
		</section>
		<section class="card pad stack">
			<h3>Money</h3>
			<dl class="kv">
				<dt>Payout account</dt><dd>{#if d.payoutAccount}{d.payoutAccount.stripe_account_id} · {d.payoutAccount.payouts_enabled ? 'payouts on' : 'not ready'}{d.payoutAccount.disabled_reason ? ` · ${d.payoutAccount.disabled_reason}` : ''}{:else}not connected{/if}</dd>
				{#each Object.entries(d.payouts) as [status, v] (status)}<dt>{status}</dt><dd>{(v as { count: number }).count} · {money((v as { cents: number }).cents)}</dd>{/each}
				<dt>Refunds</dt><dd>{d.refundCount}</dd>
				<dt>Disputes</dt><dd>{d.disputes.length}</dd>
			</dl>
		</section>
	</div>

	{#if d.disputes.length}
		<section class="card"><div class="pad"><h3>Disputes</h3></div><div class="tablewrap"><table><tbody>
			{#each d.disputes as x (x.id)}<tr><td class="small muted">{dateTime(x.created_at)}</td><td>{money(x.amount_cents)}</td><td>{x.reason}</td><td><span class="badge">{x.status}</span></td></tr>{/each}
		</tbody></table></div></section>
	{/if}
	{#if d.reports.length}
		<section class="card"><div class="pad"><h3>Reports</h3></div><div class="tablewrap"><table><tbody>
			{#each d.reports as x (x.id)}<tr><td class="small muted">{dateTime(x.created_at)}</td><td><span class="badge">{x.category}</span></td><td>{x.reason}</td><td>{x.status}</td></tr>{/each}
		</tbody></table></div></section>
	{/if}
	{#if d.ticketEvents.length}
		<section class="card"><div class="pad"><h3>Ticketed events</h3></div><div class="tablewrap"><table><tbody>
			{#each d.ticketEvents as e (e.id)}<tr><td>{e.title}</td><td class="small muted">{dateTime(e.starts_at)}</td><td><span class="badge">{e.status}</span></td><td class="r">{e.paid_orders} paid orders</td></tr>{/each}
		</tbody></table></div></section>
	{/if}
	{#if d.venues.length}
		<section class="card pad stack"><h3>Venues</h3>{#each d.venues as v (v.id)}<a href="/venues/{v.id}">{v.name}</a>{/each}</section>
	{/if}
	<section class="card">
		<div class="pad"><h3>History</h3></div>
		<div class="tablewrap"><table><tbody>
			{#each d.activity as r (r.id)}
				<tr><td class="small muted" style="white-space:nowrap">{dateTime(r.createdAt)}</td><td>{r.label}</td><td class="small">{#if r.staff}<span class="badge brand">staff</span> {/if}{#if r.actorId}<a href="/ops/accounts/{r.actorId}">{r.actorName}</a>{/if}</td><td>{#if r.detail}<pre class="detail">{JSON.stringify(r.detail)}</pre>{/if}</td></tr>
			{:else}<tr><td class="muted">Nothing recorded yet.</td></tr>{/each}
		</tbody></table></div>
	</section>
{/if}
