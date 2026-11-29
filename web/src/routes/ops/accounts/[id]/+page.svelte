<script lang="ts">
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago, dateTime } from '#lib/format.ts';

	/** One account, for Somos Sports staff: who they are, their family, roles, money, history, messages sent to them, and safety. */
	type Account = Record<string, any> & {
		id: string;
		name: string;
		email: string;
		can: { moderate: boolean; money: boolean; admin: boolean };
	};
	type Activity = { id: number; actorName: string | null; actorId: string | null; staff: boolean; label: string; action: string; targetKind: string | null; targetId: string | null; detail: Record<string, unknown> | null; status: number | null; ip: string | null; client: string | null; createdAt: string };
	type Comms = { emails: Record<string, any>[]; notifications: Record<string, any>[]; pushes: Record<string, any>[]; devices: Record<string, any>[] };

	let a = $state<Account | null>(null);
	let tab = $state<'overview' | 'money' | 'activity' | 'comms' | 'safety'>('overview');
	let activity = $state<Activity[]>([]);
	let moreActivity = $state(true);
	let comms = $state<Comms | null>(null);
	let error = $state('');
	let note = $state('');
	let busy = $state(false);
	// The one form open at a time: change email, warn, suspend, ban, delete, move a player or role.
	let form = $state<{ kind: string; [k: string]: any } | null>(null);

	const uid = $derived(page.params.id!);
	const money = (c: number | null | undefined) => (c === null || c === undefined ? '' : `$${(Number(c) / 100).toFixed(2)}`);

	async function load() {
		error = '';
		try {
			a = await api.get<Account>(`/ops/accounts/${uid}`);
		} catch (e) {
			error = errorText(e);
		}
	}
	$effect(() => {
		uid;
		a = null;
		activity = [];
		comms = null;
		moreActivity = true;
		tab = 'overview';
		load();
	});

	async function loadActivity(more = false) {
		const before = more && activity.length ? `?before=${activity[activity.length - 1].id}` : '';
		const rows = await api.get<Activity[]>(`/ops/accounts/${uid}/activity${before}`);
		activity = more ? [...activity, ...rows] : rows;
		moreActivity = rows.length === 100;
	}
	$effect(() => {
		if (tab === 'activity' && !activity.length) loadActivity().catch((e) => (error = errorText(e)));
		if (tab === 'comms' && !comms) api.get<Comms>(`/ops/accounts/${uid}/comms`).then((c) => (comms = c)).catch((e) => (error = errorText(e)));
	});

	async function act(body: Record<string, unknown>, done: string) {
		busy = true;
		error = '';
		note = '';
		try {
			const res = await api.post<Account & { deleted?: boolean }>(`/ops/accounts/${uid}`, body);
			if (res?.deleted) {
				window.location.href = '/ops/accounts';
				return;
			}
			a = res;
			note = done;
			form = null;
			activity = [];
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	async function call(path: string, body: Record<string, unknown>, done: string, confirmText?: string) {
		if (confirmText && !confirm(confirmText)) return;
		busy = true;
		error = '';
		note = '';
		try {
			await api.post(path, body);
			note = done;
			form = null;
			activity = [];
			await load();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	async function viewAs() {
		try {
			await api.post('/ops/view-as', { userId: uid });
			window.location.href = '/today';
		} catch (e) {
			error = errorText(e);
		}
	}

	const refundable = (p: { status: string; method: string | null }) => p.status === 'paid' && (p.method === 'card' || p.method === 'test');
</script>

<svelte:head><title>{a?.name ?? 'Account'} · Somos Sports staff</title></svelte:head>

<a class="back" href="/ops/accounts">← Accounts</a>
{#if error}<div class="error-box">{error}</div>{/if}
{#if note}<div class="ok-box">{note}</div>{/if}

{#if a}
	<div class="page-head">
		<div>
			<span class="small muted">{a.playerId ? 'Player login' : a.household ? 'Parent or guardian' : 'Account'} · joined {dateTime(a.createdAt)}</span>
			<h1>{a.name}</h1>
			<div class="row wrap small">
				<span>{a.email}</span>
				{#if a.emailVerified}<span class="badge ok">confirmed</span>{:else}<span class="badge warn">not confirmed</span>{/if}
				{#if a.phone}<span class="muted">{a.phone}</span>{/if}
				{#if a.staffRole}<span class="badge brand">staff: {a.staffRole}</span>{/if}
				{#if a.bannedAt}<span class="badge danger">banned {ago(a.bannedAt)}</span>{/if}
				{#if a.suspendedUntil}<span class="badge danger">suspended until {a.suspendedUntil.slice(0, 10)}</span>{/if}
				<span class="tiny faint">{a.id}</span>
			</div>
			{#if a.bannedReason && a.bannedAt}<p class="small muted">Ban reason: {a.bannedReason}</p>{/if}
			{#if a.suspendedReason && a.suspendedUntil}<p class="small muted">Suspension reason: {a.suspendedReason}</p>{/if}
		</div>
	</div>

	<section class="card pad stack">
		<div class="row wrap">
			<button class="small" onclick={viewAs} disabled={busy || !!a.bannedAt}>View the app as {a.name.split(' ')[0]}</button>
			<button class="small" onclick={() => act({ action: 'signout' }, 'Signed out of every device.')} disabled={busy}>Sign out everywhere</button>
			{#if !a.emailVerified}<button class="small" onclick={() => act({ action: 'verify' }, 'Confirmation email sent.')} disabled={busy}>Resend email confirmation</button>{/if}
			<button class="small" onclick={() => act({ action: 'reset' }, 'Password reset email sent.')} disabled={busy}>Send password reset</button>
			<button class="small" onclick={() => (form = { kind: 'email', email: '' })}>Change email</button>
			{#if a.household && !a.playerId}<button class="small" onclick={() => confirm(`Take ${a!.name} out of the ${a!.household.name}? They get an empty family of their own. Use this when they joined the wrong family.`) && act({ action: 'detach' }, 'Taken out of the family.')} disabled={busy}>Remove from family</button>{/if}
			<a class="btn small" href="/api/v1/ops/accounts/{a.id}/export" download>Export data</a>
		</div>
		{#if a.can.moderate}
			<div class="row wrap">
				<button class="small" onclick={() => (form = { kind: 'warn', message: '' })}>Warn</button>
				{#if a.suspendedUntil}
					<button class="small" onclick={() => act({ action: 'unsuspend' }, 'Suspension lifted.')} disabled={busy}>Lift suspension</button>
				{:else}
					<button class="small danger" onclick={() => (form = { kind: 'suspend', days: 7, reason: '' })}>Suspend</button>
				{/if}
				{#if a.bannedAt}
					<button class="small" onclick={() => act({ action: 'unban' }, 'Ban lifted. They can sign in again.')} disabled={busy}>Lift ban</button>
				{:else}
					<button class="small danger" onclick={() => (form = { kind: 'ban', reason: '' })}>Ban</button>
				{/if}
			</div>
		{/if}
		{#if a.can.admin}<div class="row"><button class="small ghost danger" onclick={() => (form = { kind: 'delete', confirmEmail: '' })}>Delete account (data request)</button></div>{/if}

		{#if form?.kind === 'email'}
			<form class="stack" onsubmit={(e) => (e.preventDefault(), act({ action: 'email', email: form!.email }, 'Email changed. We sent a confirmation to the new address and a notice to the old one.'))}>
				<label class="field">New email (they’ll need to confirm it) <input type="email" bind:value={form.email} required /></label>
				<div class="row"><button class="primary small" disabled={busy}>Change email</button><button type="button" class="small ghost" onclick={() => (form = null)}>Cancel</button></div>
			</form>
		{:else if form?.kind === 'warn'}
			<form class="stack" onsubmit={(e) => (e.preventDefault(), act({ action: 'warn', message: form!.message }, 'Warning sent.'))}>
				<label class="field">What they’ll read (in the app and by email; never who reported them) <textarea rows="3" bind:value={form.message} required></textarea></label>
				<div class="row"><button class="primary small" disabled={busy}>Send warning</button><button type="button" class="small ghost" onclick={() => (form = null)}>Cancel</button></div>
			</form>
		{:else if form?.kind === 'suspend'}
			<form class="stack" onsubmit={(e) => (e.preventDefault(), act({ action: 'suspend', days: form!.days, reason: form!.reason }, 'Suspended.'))}>
				<p class="small muted">Suspended accounts can’t chat, post, join or register teams. They can still see their schedule and pay what they owe.</p>
				<div class="grid-2">
					<label class="field">Days <input type="number" min="1" max="365" bind:value={form.days} required /></label>
					<label class="field">Why (they’ll see this) <input bind:value={form.reason} required maxlength="500" /></label>
				</div>
				<div class="row"><button class="primary small" disabled={busy}>Suspend</button><button type="button" class="small ghost" onclick={() => (form = null)}>Cancel</button></div>
			</form>
		{:else if form?.kind === 'ban'}
			<form class="stack" onsubmit={(e) => (e.preventDefault(), confirm(`Ban ${a!.name}? They're signed out everywhere and can't sign back in.`) && act({ action: 'ban', reason: form!.reason }, 'Banned.'))}>
				<label class="field">Why (emailed to them) <input bind:value={form.reason} required maxlength="500" /></label>
				<div class="row"><button class="primary small danger" disabled={busy}>Ban account</button><button type="button" class="small ghost" onclick={() => (form = null)}>Cancel</button></div>
			</form>
		{:else if form?.kind === 'delete'}
			<form class="stack" onsubmit={(e) => (e.preventDefault(), act({ action: 'delete', confirmEmail: form!.confirmEmail }, 'Deleted.'))}>
				<p class="small">This permanently deletes the account. If they’re the last guardian, their family and children’s profiles go too. Payment records stay. This can’t be undone.</p>
				<label class="field">Type {a.email} to confirm <input bind:value={form.confirmEmail} required /></label>
				<div class="row"><button class="primary small danger" disabled={busy}>Delete permanently</button><button type="button" class="small ghost" onclick={() => (form = null)}>Cancel</button></div>
			</form>
		{/if}
	</section>

	<div class="segmented" role="tablist">
		{#each [['overview', 'Overview'], ['money', `Money (${a.payments.length + a.orders.length})`], ['activity', 'Activity'], ['comms', 'Messages to them'], ['safety', `Safety (${a.reportsAgainst.length})`]] as [k, label] (k)}
			<button class:on={tab === k} role="tab" aria-selected={tab === k} onclick={() => (tab = k as typeof tab)}>{label}</button>
		{/each}
	</div>

	{#if tab === 'overview'}
		{#if a.household}
			<section class="card pad stack">
				<h3>{a.household.name}</h3>
				<dl class="kv">
					<dt>Guardians</dt>
					<dd>{#each a.household.guardians as g, i (g.id)}{i ? ', ' : ''}<a href="/ops/accounts/{g.id}">{g.name}</a> <span class="small muted">{g.email}</span>{/each}</dd>
				</dl>
				<div class="tablewrap"><table>
					<thead><tr><th>Player</th><th>Born</th><th>Teams</th><th></th></tr></thead>
					<tbody>
						{#each a.household.players as p (p.id)}
							<tr>
								<td>{p.name}{#if p.loginUserId} <a class="small" href="/ops/accounts/{p.loginUserId}">(login)</a>{/if}</td>
								<td class="small">{p.birthdate}</td>
								<td class="small">{#each p.teams as t, i (t.id)}{i ? ', ' : ''}<a href="/ops/orgs/team/{t.id}">{t.name}</a> <span class="muted">{t.season}{t.jersey ? ` #${t.jersey}` : ''}</span>{:else}<span class="muted">none</span>{/each}</td>
								<td class="r"><button class="small ghost" onclick={() => (form = { kind: 'player', playerId: p.id, name: p.name, toEmail: '' })}>Move to another family</button></td>
							</tr>
							{#if form?.kind === 'player' && form.playerId === p.id}
								<tr><td colspan="4">
									<form class="row wrap" onsubmit={(e) => (e.preventDefault(), call(`/ops/players/${p.id}/move`, { toEmail: form!.toEmail }, `${p.name} moved.`, `Move ${p.name} (roster spots, RSVPs and unpaid dues) to that parent's family?`))}>
										<input type="email" bind:value={form.toEmail} placeholder="Email of the right parent or guardian" required style="max-width:340px" />
										<button class="primary small" disabled={busy}>Move {p.name.split(' ')[0]}</button>
										<button type="button" class="small ghost" onclick={() => (form = null)}>Cancel</button>
									</form>
								</td></tr>
							{/if}
						{/each}
					</tbody>
				</table></div>
			</section>
		{/if}
		{#if a.pendingConsent.length}
			<section class="card pad stack">
				<h3>Parental consent waiting</h3>
				{#each a.pendingConsent as c (c.playerId)}
					<div class="row wrap"><span class="grow">{c.player}’s login ({c.childEmail}) · asked {ago(c.createdAt)} {#if c.expired}<span class="badge warn">link expired</span>{/if}</span>
						<button class="small" onclick={() => call(`/ops/consent/${c.playerId}`, {}, 'Consent request sent again.')} disabled={busy}>Send again</button></div>
				{/each}
			</section>
		{/if}
		<section class="card pad stack">
			<h3>Roles</h3>
			{#each [['team', a.roles.teams], ['club', a.roles.clubs], ['org', a.roles.orgs]] as [scope, list] (scope)}
				{#each list as r (r.id + r.role)}
					<div class="row wrap">
						<span class="badge">{scope}</span>
						{#if scope === 'club'}<span class="grow">{r.name}</span>{:else}<a class="grow" href="/ops/orgs/{scope}/{r.id}">{r.name}{r.season ? ` (${r.season})` : ''}</a>{/if}
						<span class="small muted">{r.role}</span>
						{#if r.trust && r.trust !== 'normal'}<span class="badge danger">{r.trust}</span>{/if}
						<button class="small ghost" onclick={() => (form = { kind: 'role', scope, scopeId: r.id, name: r.name, toEmail: '' })}>Move to another account</button>
					</div>
					{#if form?.kind === 'role' && form.scopeId === r.id}
						<form class="row wrap" onsubmit={(e) => (e.preventDefault(), call('/ops/roles/move', { fromUserId: a!.id, toEmail: form!.toEmail, scope: form!.scope, scopeId: form!.scopeId }, 'Role moved.'))}>
							<input type="email" bind:value={form.toEmail} placeholder="Email of the right account" required style="max-width:340px" />
							<button class="primary small" disabled={busy}>Move {String(scope)} roles</button>
							<button type="button" class="small ghost" onclick={() => (form = null)}>Cancel</button>
						</form>
					{/if}
				{/each}
			{/each}
			{#if !a.roles.teams.length && !a.roles.clubs.length && !a.roles.orgs.length}<p class="small muted">No coaching, club or organization roles.</p>{/if}
		</section>
		{#if a.familyLinks.length}
			<section class="card pad stack">
				<h3>Family invites from coaches</h3>
				<div class="tablewrap"><table>
					<thead><tr><th>Team</th><th>Players</th><th>Sent to</th><th>Status</th><th></th></tr></thead>
					<tbody>
						{#each a.familyLinks as f (f.id)}
							<tr>
								<td><a href="/ops/orgs/team/{f.teamId}">{f.team}</a></td>
								<td class="small">{f.players.map((p: { firstName: string }) => p.firstName).join(', ')}</td>
								<td class="small">{f.guardianEmail ?? '(shared by hand)'}</td>
								<td><span class="badge">{f.status}</span>{#if f.linkedUserId && f.linkedUserId !== a.id} <a class="small" href="/ops/accounts/{f.linkedUserId}">linked by someone else</a>{/if}</td>
								<td class="r">{#if f.status !== 'linked'}<button class="small ghost" onclick={() => (form = { kind: 'link', id: f.id, email: f.guardianEmail ?? '' })}>Fix and resend</button>{/if}</td>
							</tr>
							{#if form?.kind === 'link' && form.id === f.id}
								<tr><td colspan="5">
									<form class="row wrap" onsubmit={(e) => (e.preventDefault(), call(`/ops/family-links/${f.id}`, { email: form!.email }, 'Invite sent.'))}>
										<input type="email" bind:value={form.email} required style="max-width:340px" />
										<button class="primary small" disabled={busy}>Send to this email</button>
										<button type="button" class="small ghost" onclick={() => (form = null)}>Cancel</button>
									</form>
								</td></tr>
							{/if}
						{/each}
					</tbody>
				</table></div>
			</section>
		{/if}
		<section class="card pad stack">
			<h3>Signed in on</h3>
			{#each a.sessions as s, i (i)}<div class="small">{s.client} · since {dateTime(s.created_at)}</div>{:else}<p class="small muted">Not signed in anywhere.</p>{/each}
			{#if a.devices.length}<div class="small muted">Push: {a.devices.map((d: { platform: string }) => d.platform).join(', ')}</div>{/if}
		</section>
	{:else if tab === 'money'}
		<section class="card">
			<div class="pad"><h3>Dues, fees and registration</h3></div>
			<div class="tablewrap"><table>
				<thead><tr><th>What</th><th>To</th><th>Status</th><th class="r">Amount</th><th>Stripe</th><th></th></tr></thead>
				<tbody>
					{#each a.payments as p (p.id)}
						<tr>
							<td>{p.title}{#if p.player} <span class="small muted">for {p.player}</span>{/if}<div class="tiny faint">{p.id}</div></td>
							<td class="small">{p.payee}</td>
							<td><span class="badge" class:ok={p.status === 'paid'} class:warn={p.status === 'due'}>{p.status}</span>{#if p.method}<span class="small muted"> {p.method}</span>{/if}{#if p.paidAt}<div class="tiny muted">{dateTime(p.paidAt)}</div>{/if}</td>
							<td class="r">{money(p.chargedCents ?? p.amountCents)}</td>
							<td class="tiny muted">{p.checkoutId ?? ''}{#if p.stripeChargeId}<br />{p.stripeChargeId}{/if}{#if p.payoutStatus}<br />payout {p.payoutStatus}{/if}</td>
							<td class="r">{#if a.can.money && refundable(p)}<button class="small danger" disabled={busy} onclick={() => call(`/ops/payments/${p.id}/refund`, {}, 'Refunded.', `Refund ${money(p.chargedCents ?? p.amountCents)} for ${p.title} to the card? The payee's share is taken back.`)}>Refund</button>{/if}</td>
						</tr>
					{:else}<tr><td colspan="6" class="muted">No payments.</td></tr>{/each}
				</tbody>
			</table></div>
		</section>
		<section class="card">
			<div class="pad"><h3>Ticket orders</h3></div>
			<div class="tablewrap"><table>
				<thead><tr><th>Event</th><th>Status</th><th class="r">Tickets</th><th class="r">Paid</th><th>Stripe</th><th></th></tr></thead>
				<tbody>
					{#each a.orders as o (o.id)}
						<tr>
							<td>{o.title} <span class="small muted">{dateTime(o.startsAt)}</span><div class="tiny faint">{o.id} · {o.buyerEmail}</div></td>
							<td><span class="badge" class:ok={o.status === 'paid'}>{o.status}</span></td>
							<td class="r">{o.tickets}</td>
							<td class="r">{money(o.chargedCents)}</td>
							<td class="tiny muted">{o.checkoutId ?? ''}</td>
							<td class="r">{#if a.can.money && refundable(o)}<button class="small danger" disabled={busy} onclick={() => call(`/ops/orders/${o.id}/refund`, {}, 'Order refunded.', `Refund ${money(o.chargedCents)} for ${o.title}? The tickets stop working.`)}>Refund</button>{/if}</td>
						</tr>
					{:else}<tr><td colspan="6" class="muted">No ticket orders.</td></tr>{/each}
				</tbody>
			</table></div>
		</section>
	{:else if tab === 'activity'}
		<section class="card">
			<div class="tablewrap"><table>
				<thead><tr><th>When</th><th>What</th><th>By</th><th>Details</th></tr></thead>
				<tbody>
					{#each activity as r (r.id)}
						<tr>
							<td class="small muted" style="white-space:nowrap">{dateTime(r.createdAt)}</td>
							<td>{r.label}{#if r.targetKind && r.targetId}<div class="tiny faint">{r.targetKind} {r.targetId}</div>{/if}</td>
							<td class="small">{#if r.staff}<span class="badge brand">staff</span> {/if}{r.actorId === a.id ? 'them' : (r.actorName ?? '')}<div class="tiny faint">{[r.client, r.ip].filter(Boolean).join(' · ')}</div></td>
							<td>{#if r.detail}<pre class="detail">{JSON.stringify(r.detail)}</pre>{/if}{#if r.label === r.action}{:else}<div class="tiny faint">{r.action}</div>{/if}</td>
						</tr>
					{:else}<tr><td colspan="4" class="muted">Nothing recorded yet.</td></tr>{/each}
				</tbody>
			</table></div>
			{#if moreActivity && activity.length}<div class="pad"><button class="small" onclick={() => loadActivity(true)}>Older</button></div>{/if}
		</section>
	{:else if tab === 'comms'}
		{#if comms}
			<section class="card">
				<div class="pad"><h3>Emails</h3></div>
				<div class="tablewrap"><table>
					<tbody>{#each comms.emails as e (e.id)}<tr><td class="small muted" style="white-space:nowrap">{dateTime(e.created_at)}</td><td>{e.subject}</td><td><span class="badge" class:ok={e.status === 'sent'} class:danger={e.status === 'failed'}>{e.status}</span>{#if e.error}<div class="tiny muted">{e.error}</div>{/if}</td></tr>{:else}<tr><td class="muted">No emails.</td></tr>{/each}</tbody>
				</table></div>
			</section>
			<section class="card">
				<div class="pad"><h3>Notifications in the app</h3></div>
				<div class="tablewrap"><table>
					<tbody>{#each comms.notifications as n, i (i)}<tr><td class="small muted" style="white-space:nowrap">{dateTime(n.created_at)}</td><td><span class="bold">{n.title}</span><div class="small muted">{n.body}</div></td><td class="small muted">{n.kind}{n.read_at ? ' · read' : ''}</td></tr>{:else}<tr><td class="muted">None.</td></tr>{/each}</tbody>
				</table></div>
			</section>
			<section class="card">
				<div class="pad"><h3>Push delivery</h3><p class="small muted">Devices: {comms.devices.map((d) => d.platform).join(', ') || 'none registered'}</p></div>
				<div class="tablewrap"><table>
					<tbody>{#each comms.pushes as p, i (i)}<tr><td class="small muted">{dateTime(p.created_at)}</td><td>{p.platform}</td><td><span class="badge" class:danger={p.status === 'failed'}>{p.status}</span> <span class="tiny muted">{p.attempts} tries {p.last_error ?? ''}</span></td></tr>{:else}<tr><td class="muted">No pushes queued recently.</td></tr>{/each}</tbody>
				</table></div>
			</section>
		{/if}
	{:else if tab === 'safety'}
		<section class="card">
			<div class="pad"><h3>Reports about them</h3></div>
			<div class="tablewrap"><table>
				<tbody>{#each a.reportsAgainst as r (r.id)}<tr><td class="small muted">{dateTime(r.created_at)}</td><td><span class="badge">{r.source === 'message' ? 'message' : 'report'}</span> <span class="badge" class:danger={['child_safety', 'fraud'].includes(r.category)}>{r.category}</span></td><td>{r.reason}</td><td>{r.status}</td></tr>{:else}<tr><td class="muted">None.</td></tr>{/each}</tbody>
			</table></div>
		</section>
		<section class="card">
			<div class="pad"><h3>Reports they filed</h3></div>
			<div class="tablewrap"><table>
				<tbody>{#each a.reportsFiled as r (r.id)}<tr><td class="small muted">{dateTime(r.created_at)}</td><td>{r.label}</td><td>{r.category}</td><td>{r.status}</td></tr>{:else}<tr><td class="muted">None.</td></tr>{/each}</tbody>
			</table></div>
		</section>
	{/if}
{/if}
