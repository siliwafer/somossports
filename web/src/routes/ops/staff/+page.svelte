<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { dateTime } from '#lib/format.ts';

	/** Who's on the Somos Sports team, their roles, and everything staff have done. */
	type Staff = { staff: { user_id: string; name: string; email: string; role: string; created_at: string; added_by_name: string | null }[]; bootstrap: string[]; roles: string[]; me: string };
	type Log = { id: number; actorId: string | null; actorName: string | null; label: string; action: string; targetKind: string | null; targetId: string | null; subjectId: string | null; detail: Record<string, unknown> | null; createdAt: string };
	let data = $state<Staff | null>(null);
	let log = $state<Log[]>([]);
	let error = $state('');
	let form = $state({ email: '', role: 'support' });

	onMount(async () => {
		try {
			[data, log] = await Promise.all([api.get<Staff>('/ops/staff'), api.get<Log[]>('/ops/log')]);
		} catch (e) {
			error = errorText(e);
		}
	});

	async function set(email: string, role: string | null) {
		error = '';
		try {
			data = await api.post<Staff>('/ops/staff', { email, role });
			form.email = '';
		} catch (e) {
			error = errorText(e);
		}
	}
	async function older() {
		const more = await api.get<Log[]>(`/ops/log?before=${log[log.length - 1].id}`);
		log = [...log, ...more];
	}
	const ROLE_HELP: Record<string, string> = {
		support: 'Accounts, history, fixing invites and emails, view as, imports, venues, consent',
		moderator: 'Support, plus acting on reports: warn, remove content, suspend, ban; trust',
		finance: 'Support, plus refunds, disputes and trust',
		admin: 'Everything, plus staff roles and deleting accounts'
	};
</script>

<svelte:head><title>Staff · Somos Sports staff</title></svelte:head>

<div class="page-head"><div><span class="small muted">Somos Sports staff</span><h1>Staff</h1></div></div>
{#if error}<div class="error-box">{error}</div>{/if}
{#if data}
	<section class="card pad stack">
		<dl class="kv">{#each data.roles as r (r)}<dt class="bold">{r}</dt><dd class="small">{ROLE_HELP[r]}</dd>{/each}</dl>
		{#if data.bootstrap.length}<p class="small muted">Also admins through OPS_EMAILS: {data.bootstrap.join(', ')}</p>{/if}
	</section>
	<section class="card">
		<div class="tablewrap"><table>
			<thead><tr><th>Name</th><th>Role</th><th>Added</th><th></th></tr></thead>
			<tbody>
				{#each data.staff as s (s.user_id)}
					<tr>
						<td><a href="/ops/accounts/{s.user_id}">{s.name}</a><div class="tiny muted">{s.email}</div></td>
						<td>
							{#if data.me === 'admin'}
								<select value={s.role} onchange={(e) => set(s.email, e.currentTarget.value)} style="width:auto">{#each data.roles as r (r)}<option value={r}>{r}</option>{/each}</select>
							{:else}{s.role}{/if}
						</td>
						<td class="small muted">{dateTime(s.created_at)}{s.added_by_name ? ` by ${s.added_by_name}` : ''}</td>
						<td class="r">{#if data.me === 'admin'}<button class="small ghost danger" onclick={() => confirm(`Remove ${s.name} from staff?`) && set(s.email, null)}>Remove</button>{/if}</td>
					</tr>
				{:else}
					<tr><td colspan="4" class="muted">No staff roles yet.</td></tr>
				{/each}
			</tbody>
		</table></div>
	</section>
	{#if data.me === 'admin'}
		<form class="card pad row wrap" onsubmit={(e) => (e.preventDefault(), set(form.email, form.role))}>
			<input type="email" bind:value={form.email} placeholder="Their Somos Sports account email" required style="max-width:320px" />
			<select bind:value={form.role} style="width:auto">{#each data.roles as r (r)}<option value={r}>{r}</option>{/each}</select>
			<button class="primary small">Add to staff</button>
		</form>
	{/if}
{/if}

<section class="card">
	<div class="pad"><h3>Staff log</h3><p class="small muted">Everything staff have done, newest first. It can’t be edited.</p></div>
	<div class="tablewrap"><table>
		<tbody>
			{#each log as r (r.id)}
				<tr>
					<td class="small muted" style="white-space:nowrap">{dateTime(r.createdAt)}</td>
					<td class="small">{#if r.actorId}<a href="/ops/accounts/{r.actorId}">{r.actorName}</a>{:else}{r.actorName}{/if}</td>
					<td>{r.label}<div class="tiny faint">{r.targetKind ?? ''} {r.targetId ?? ''}</div></td>
					<td class="small">{#if r.subjectId}<a href="/ops/accounts/{r.subjectId}">account</a>{/if}</td>
					<td>{#if r.detail}<pre class="detail">{JSON.stringify(r.detail)}</pre>{/if}</td>
				</tr>
			{:else}
				<tr><td class="muted">Nothing yet.</td></tr>
			{/each}
		</tbody>
	</table></div>
	{#if log.length >= 200}<div class="pad"><button class="small" onclick={older}>Older</button></div>{/if}
</section>
