<script lang="ts">
	import { tr, trv } from '#lib/i18n/index.svelte.ts';
	import Payouts from '#lib/components/Payouts.svelte';
	import { sport } from '#lib/sports.ts';
	import { refreshAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { cap } from '#lib/format.ts';

	let { data } = $props();
	const c = $derived(data.club);
	let email = $state('');
	let role = $state('director');
	let error = $state('');

	async function addRole(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			await api.post(`/clubs/${c.id}/roles`, { email, role });
			email = '';
			refreshAll();
		} catch (err) {
			error = errorText(err);
		}
	}

	async function removeRole(s: { userId: string; name: string; role: string }) {
		if (!confirm(tr('Take {0} off as {1}?', [s.name, trv(s.role)]))) return;
		error = '';
		try {
			await api.del(`/clubs/${c.id}/roles?userId=${encodeURIComponent(s.userId)}&role=${encodeURIComponent(s.role)}`);
			refreshAll();
		} catch (err) {
			error = errorText(err);
		}
	}
</script>

<svelte:head><title>{tr("{0} · Somos Sports", [c.name])}</title></svelte:head>

<div class="stack" style="gap:18px">
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:8px">
		<span class="kicker">{tr("Club")}</span>
		<h1>{c.name}</h1>
		<p class="muted small">{tr("Your roles: {0}", [c.roles.map(trv).join(', ')])}</p>
	</div>
	<div class="stats">
		{#each [['Teams', c.totals.teams], ['Players', c.totals.players], ['Coaches', c.totals.coaches], ['Upcoming events', c.totals.events]] as [label, n]}
			<div class="card pad"><div class="section-title">{tr(String(label))}</div><div class="num">{n}</div></div>
		{/each}
	</div>
	<section class="card">
		<div class="row between pad"><h2>{tr("Teams")}</h2><a class="btn small" href="/teams">{tr("+ New team")}</a></div>
		<table>
			<thead><tr><th>{tr("Team")}</th><th>{tr("Sport")}</th><th>{tr("Coaches")}</th><th class="r">{tr("Players")}</th><th class="r">{tr("Upcoming")}</th></tr></thead>
			<tbody>
				{#each c.teams as t (t.id)}
					<tr>
						<td><a href="/teams/{t.id}" class="row"><span class="dot" style="background:{t.color}"></span>{t.name}</a></td>
						<td>{tr(sport(t.sport).label)} · {t.season}</td>
						<td class="muted">{t.staff ?? '—'}</td>
						<td class="r">{t.rosterCount}</td>
						<td class="r">{t.upcomingEvents}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
	<Payouts kind="club" id={c.id} />
	<section class="card pad stack">
		<h2>{tr("Club staff")}</h2>
		{#each c.staff as s (s.userId + s.role)}
			<div class="row"><span class="grow"><span class="bold">{s.name}</span> <span class="small muted">{s.email}</span></span><span class="badge brand">{trv(s.role)}</span>{#if c.roles.includes('owner')}<button class="small ghost danger" onclick={() => removeRole(s)}>{tr('Remove')}</button>{/if}</div>
		{/each}
		{#if c.roles.includes('owner')}
			{#if error}<div class="error-box">{error}</div>{/if}
			<form class="row wrap" onsubmit={addRole}>
				<input type="email" style="max-width:260px" bind:value={email} placeholder={tr("Their account email")} required />
				<select style="width:auto" bind:value={role}>
					<option value="director">{tr("Director")}</option><option value="registrar">{tr("Registrar")}</option><option value="treasurer">{tr("Treasurer")}</option><option value="scheduler">{tr("Field & referee scheduler")}</option><option value="owner">{tr("Owner")}</option>
				</select>
				<button>{tr("Add")}</button>
			</form>
		{/if}
	</section>
	<p class="small faint">{tr("Registration, payments and compliance tools arrive in Phase 2.")}</p>
</div>

<style>
	.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
	.num { font-size: 1.8rem; font-weight: 750; }
	table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
	th, td { text-align: left; padding: 10px 16px; border-top: 1px solid var(--border); }
	th { font-size: 0.75rem; text-transform: uppercase; color: var(--muted); letter-spacing: 0.05em; }
	.r { text-align: right; font-variant-numeric: tabular-nums; }
	td a { color: var(--text); font-weight: 600; }
	@media (max-width: 640px) { th:nth-child(3), td:nth-child(3), th:nth-child(2), td:nth-child(2) { display: none; } }
</style>
