<script lang="ts">
	import { sport } from '#lib/sports.ts';
	import { page } from '$app/state';
	import { refreshAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago, cap } from '#lib/format.ts';
	import PlayerProfile from '#lib/components/PlayerProfile.svelte';
	import type { Player } from '#lib/types.ts';

	let { data } = $props();
	const h = $derived(data.household);
	const guardian = $derived(data.user!.isGuardian);

	let error = $state('');
	let adding = $state(page.url.searchParams.has('welcome'));
	let np = $state({ firstName: '', lastName: '', birthdate: '' });
	let invite = $state<{ code: string } | null>(null);
	let loginFor = $state<string | null>(null);
	let login = $state({ email: '', password: '', parentalConsent: false });
	let activity = $state<{ id: string; data: any } | null>(null);
	let detailsFor = $state<string | null>(null);

	async function run(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			await refreshAll();
		} catch (e) {
			error = errorText(e);
		}
	}

	const addPlayer = (e: SubmitEvent) => {
		e.preventDefault();
		run(async () => {
			await api.post('/household/players', { ...np, lastName: np.lastName || undefined });
			np = { firstName: '', lastName: '', birthdate: '' };
			adding = false;
		});
	};
	const setColor = (p: Player, color: string) => run(() => api.patch(`/household/players/${p.id}`, { color }));
	const removePlayer = (p: Player) => confirm(`Remove ${p.firstName} from your household? Their RSVPs and team spots are removed too.`) && run(() => api.del(`/household/players/${p.id}`));
	const makeInvite = () => run(async () => (invite = await api.post('/household/invites')));
	const createLogin = (e: SubmitEvent, p: Player) => {
		e.preventDefault();
		run(async () => {
			// Under 13, the player comes back with consentPending and the card shows "Waiting for your consent".
			await api.post<Player>(`/household/players/${p.id}/login`, login);
			loginFor = null;
			login = { email: '', password: '', parentalConsent: false };
		});
	};
	const removeLogin = (p: Player) => confirm(p.hasLogin ? `Remove ${p.firstName}'s login? Their profile stays.` : `Cancel the consent request for ${p.firstName}'s login?`) && run(() => api.del(`/household/players/${p.id}/login`));
	async function showActivity(p: Player) {
		if (activity?.id === p.id) return (activity = null);
		activity = { id: p.id, data: await api.get(`/household/players/${p.id}/activity`) };
	}

	const tierText = { child: 'Under 13 · parent-managed', teen: '13–17 · own login allowed', adult: '18+ · full account' };
	const swatches = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4d7c0f'];
</script>

<svelte:head><title>Family · TeamLedger</title></svelte:head>

<div class="stack" style="gap:18px; max-width:860px">
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:8px"><span class="kicker">Household</span><h1>{h.name}</h1></div>
	{#if error}<div class="error-box">{error}</div>{/if}

	<section class="card pad stack">
		<div class="row between wrap">
			<h2>Kids</h2>
			{#if guardian}<button class="small primary" onclick={() => (adding = !adding)}>+ Add a player</button>{/if}
		</div>
		{#if adding}
			<form class="grid-3 sub" onsubmit={addPlayer}>
				<label class="field">First name <input bind:value={np.firstName} required /></label>
				<label class="field">Last name <input bind:value={np.lastName} placeholder={h.name.replace(/ family$/i, '')} /></label>
				<label class="field">Birthday <input type="date" bind:value={np.birthdate} required /></label>
				<div class="row"><button class="primary">Add</button><button type="button" class="ghost" onclick={() => (adding = false)}>Cancel</button></div>
			</form>
		{/if}
		{#each h.players as p (p.id)}
			<div class="player">
				<div class="row wrap">
					<span class="avatar" style="background:{p.color}">{p.firstName[0]}</span>
					<div class="grow">
						<div class="bold">{p.firstName} {p.lastName} <span class="muted small">· age {p.age}</span></div>
						<div class="small muted">{tierText[p.tier]}</div>
					</div>
					{#if guardian}
						<div class="row swatches" aria-label="Calendar colour for {p.firstName}">
							{#each swatches as s}<button class="sw" class:on={p.color === s} style="background:{s}" aria-label="Colour {s}" onclick={() => setColor(p, s)}></button>{/each}
						</div>
					{/if}
				</div>
				<div class="row wrap small">
					{#each p.teams as t (t.id)}<a class="chip" href="/teams/{t.id}">{sport(t.sport).label} · {t.name}{t.jersey ? ` #${t.jersey}` : ''}</a>{:else}<span class="faint">Not on a team yet: use the coach's invite code on the <a href="/me">Me page</a>, or <a href="/discover">find a team</a>.</span>{/each}
				</div>
				{#if guardian}
					<div class="row wrap small">
						{#if p.hasLogin}
							<span class="badge ok">Has a login · {p.loginEmail}</span>
							{#if p.tier === 'teen'}<button class="small" onclick={() => showActivity(p)}>{activity?.id === p.id ? 'Hide activity' : 'View activity'}</button>{/if}
							<button class="small ghost danger" onclick={() => removeLogin(p)}>Remove login</button>
						{:else if p.consentPending}
							<span class="badge warn">Waiting for your consent: check your email</span>
							<button class="small" onclick={() => (loginFor = loginFor === p.id ? null : p.id)}>Send again</button>
							<button class="small ghost danger" onclick={() => removeLogin(p)}>Cancel request</button>
						{:else}
							<button class="small" onclick={() => (loginFor = loginFor === p.id ? null : p.id)}>Give {p.firstName} a login</button>
						{/if}
						<button class="small" onclick={() => (detailsFor = detailsFor === p.id ? null : p.id)}>{detailsFor === p.id ? 'Hide private details' : 'Private details'}</button>
						<button class="small ghost danger" onclick={() => removePlayer(p)}>Remove</button>
					</div>
				{/if}
				{#if detailsFor === p.id}<div class="sub"><PlayerProfile playerId={p.id} color={p.color} /></div>{/if}
				{#if loginFor === p.id}
					<form class="stack sub" onsubmit={(e) => createLogin(e, p)}>
						{#if p.tier === 'child'}
							<p class="small badge warn" style="padding:8px 10px">{p.firstName} is under 13. Their login is restricted to the schedule, with no messaging or RSVPs. US law (COPPA) needs your verified consent: we'll email you a notice and a link to confirm, and the login is created only when you do.</p>
						{/if}
						<div class="grid-2">
							<label class="field">{p.firstName}'s email <input type="email" bind:value={login.email} required /></label>
							<label class="field">Password <input type="password" minlength="8" maxlength="200" bind:value={login.password} required /></label>
						</div>
						{#if p.tier === 'child'}
							<label class="row small"><input type="checkbox" bind:checked={login.parentalConsent} required /> I am {p.firstName}'s parent or legal guardian and I consent to this restricted account.</label>
						{/if}
						<div class="row"><button class="primary small">{p.tier === 'child' ? 'Email me the consent request' : 'Create login'}</button></div>
					</form>
				{/if}
				{#if activity?.id === p.id}
					<div class="sub stack">
						<h3 class="section-title">Recent RSVPs</h3>
						{#each activity.data.rsvps as r}<div class="small"><span class="st st-{r.status}">{r.status === 'yes' ? 'Going' : r.status === 'no' ? 'Out' : 'Maybe'}</span> {r.label} <span class="faint">· {ago(r.at)}</span></div>{:else}<p class="small faint">None yet.</p>{/each}
						<h3 class="section-title">Recent messages</h3>
						{#each activity.data.messages as m}<div class="small"><a href="/chat/{m.channelId}">{m.channelName || 'Direct message'}</a>: {m.body} <span class="faint">· {ago(m.at)}</span></div>{:else}<p class="small faint">None yet.</p>{/each}
					</div>
				{/if}
			</div>
		{:else}
			<p class="muted">No kids yet. Add each child once, then they can join any number of teams.</p>
		{/each}
	</section>

	<section class="card pad stack">
		<div class="row between wrap">
			<h2>Parents & guardians</h2>
			{#if guardian}<button class="small" onclick={makeInvite}>Invite another guardian</button>{/if}
		</div>
		{#each h.guardians as g (g.id)}
			<div class="row"><span class="avatar neutral">{g.name[0]}</span><div class="grow"><div class="bold">{g.name}{g.id === data.user?.id ? ' (you)' : ''}</div><div class="small muted">{g.email}</div></div></div>
		{/each}
		{#if invite}
			<div class="sub stack">
				<p class="small">Send this to a co-parent, step-parent or grandparent. They get their own login, notifications, calendar and payment method.</p>
				<code class="inline" style="font-size:1rem">{page.url.origin}/signup?invite={invite.code}</code>
				<p class="tiny faint">Code {invite.code} · expires in 14 days</p>
			</div>
		{/if}
	</section>
</div>

<style>
	.player { border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 12px; display: flex; flex-direction: column; gap: 10px; }
	.avatar { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; color: white; font-weight: 700; flex: none; }
	.avatar.neutral { background: var(--surface-2); color: var(--text); }
	.swatches { gap: 4px; }
	.sw { width: 18px; height: 18px; border-radius: 50%; padding: 0; border: 2px solid transparent; }
	.sw.on { border-color: var(--text); }
	.sub { background: var(--surface-2); padding: 12px; border-radius: var(--radius-sm); }
	.grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; align-items: end; }
	.st { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .06em; font-size: .85rem; margin-right: 4px; }
	.st-yes { color: var(--ok); } .st-no { color: var(--danger); } .st-maybe { color: var(--warn); }
</style>
