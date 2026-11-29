<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { ago } from '#lib/format.ts';

	let { data, form } = $props();
	let open = $state<number | null>(null);
	let resetting = $state(false);
	let progress = $state<{ running: boolean; seconds: number | null; error: string | null; startedAt: string | null } | null>(null);

	// The reseed runs in the background and signs everyone out: follow it here, then sign in again.
	async function follow() {
		resetting = true;
		const t0 = Date.now();
		while (true) {
			await new Promise((r) => setTimeout(r, 2000));
			const s = await fetch('/dev/status').then((r) => r.json()).catch(() => null);
			if (!s) continue;
			progress = { ...s, seconds: s.running ? Math.round((Date.now() - t0) / 1000) : s.seconds };
			if (!s.running) break;
		}
		resetting = false;
	}

	// New emails and pushes show up without reloading.
	onMount(() => {
		if (data.reseed.running) void follow();
		const t = setInterval(() => !resetting && invalidateAll(), 3000);
		return () => clearInterval(t);
	});

	const accounts = [
		['ana', 'Parent of Mia (11), Leo (14), Sofia (8)'],
		['marco', 'Second parent, same household'],
		['leo', '14-year-old player with his own login'],
		['coach.dana', 'Coach: Thunder U12G and Sparks U9G'],
		['coach.sam', 'Coach: Harbor Hawks U14B'],
		['director', 'Club director, Bayside Youth Sports'],
		['wei', 'Parent of Ava (11)'],
		['ngozi', 'Parent of Jayden (14)'],
		['grace', 'New family, waiting to hear from Thunder'],
		['coach.riley', 'Coach: swimming, track and tennis'],
		['coach.priya', 'Coach: volleyball and flag football'],
		['coach.mike', 'Coach: Strikers soccer, Lightning basketball'],
		['coach.lisa', 'Coach: Fury volleyball, Blaze softball'],
		['coach.jason', 'Coach: Ice Hawks hockey, Coastside lacrosse'],
		['coach.ashley', 'Coach: Sparkle Cheer'],
		['coach.tony', 'Coach: Belmont Bolts (not listed publicly)'],
		['jennifer.smith', 'One of 70 more families: first.last@ for each parent'],
		['rec.admin', 'San Mateo Parks & Rec: leagues, brackets, refs'],
		['ref.marcus', 'Referee: basketball and soccer, games assigned'],
		['ref.olivia', 'Referee: has a request waiting for a yes'],
		['manager.tess', 'Team manager (not coach): Thunder U12G'],
		['registrar', 'Club registrar: Bayside Youth Sports'],
		['treasurer', 'Club treasurer: Bayside Youth Sports'],
		['club.scheduler', 'Club scheduler: Bayside Youth Sports'],
		['league.scheduler', 'League scheduler: San Mateo Parks & Rec'],
		['refcoord', 'Ref coordinator: San Mateo Parks & Rec'],
		['tickets', 'Ticketing staff: Parks & Rec and Aragon High'],
		['gate', 'Gate scanner: Aragon homecoming tonight has fans already scanned in'],
		['ad.martinez', 'Athletic director: Aragon High, ticketed home games'],
		['nina', 'Kid login (8), Wei approved it: restricted, no chat or RSVPs'],
		['grandma.rose', 'Grandparent: second guardian in the Okafor family'],
		['jamal', 'Parent of a free agent waiting to be placed'],
		['fan.alex', 'Fan: bought tickets, no team'],
		['newbie', 'Brand-new sign-up: sees the welcome questions'],
		['ops', 'Somos Sports staff console (/ops), admin'],
		['support', 'Somos Sports staff console (/ops), support']
	];
</script>

<svelte:head><title>Test tools · Somos Sports</title></svelte:head>

<div class="stack dev" style="gap:18px; max-width:900px; margin:0 auto; padding:16px">
	<div class="page-head">
		<h1>Test tools</h1>
		<span class="badge warn">{data.deployed ? 'Test server · staff only' : 'Development only'}</span>
	</div>
	<p class="muted small">Not on somossports.com. Emails and pushes below were not really sent: open the links from here instead.</p>

	<section class="card pad stack">
		<h2>Demo accounts</h2>
		<p class="small muted">Every password is <code class="inline">{data.password}</code>. Each address ends in <code class="inline">@demo.somossports.com</code>.</p>
		<table>
			<tbody>
				{#each accounts as [who, what]}
					<tr><td><code class="inline">{who}@</code></td><td class="small">{what}</td></tr>
				{/each}
			</tbody>
		</table>
	</section>

	<section class="card pad stack">
		<div class="row between wrap">
			<h2>Inbox <span class="muted small">({data.emails.length})</span></h2>
			{#if data.emails.length}<form method="POST" action="?/clearInbox" use:enhance><button class="small ghost">Clear</button></form>{/if}
		</div>
		<p class="small muted">Verification, password reset and parental consent emails, newest first. Kept in memory, so restarting the server empties it.</p>
		{#each data.emails as m (m.n)}
			<div class="mail">
				<button class="mail-head ghost" onclick={() => (open = open === m.n ? null : m.n)}>
					<span class="bold">{m.subject}</span>
					<span class="small muted">to {m.to}</span>
				</button>
				<div class="row wrap small">
					{#each m.links.filter((l) => !/privacy|terms/.test(l)) as l}<a class="btn small" href={l}>Open {new URL(l).pathname.split('/')[1]} link</a>{/each}
				</div>
				{#if open === m.n}<pre>{m.text}</pre>{/if}
			</div>
		{:else}
			<p class="small faint">No emails yet. Try signing up, "Forgot password?", or giving an under-13 player a login.</p>
		{/each}
	</section>

	<section class="card pad stack">
		<h2>Push notifications</h2>
		<p class="small muted">
			Without Apple and Firebase keys, pushes to the iOS Simulator and the Android emulator on this Mac are delivered locally,
			so they still pop up there. Other phones only appear here.
		</p>
		<h3 class="section-title">Registered devices</h3>
		{#each data.devices as d}
			<div class="small">{d.platform === 'ios' ? 'iOS' : 'Android'} · {d.name} · {d.environment} · {ago(d.updated_at)}</div>
		{:else}
			<p class="small faint">None. Sign in on the iOS Simulator or Android emulator and allow notifications.</p>
		{/each}
		<h3 class="section-title">Recent pushes</h3>
		{#each data.pushes as p (p.id)}
			<div class="small push">
				<span class="badge {p.status === 'sent' ? 'ok' : p.status === 'failed' ? 'danger' : 'warn'}">{p.status}</span>
				<span>{p.platform} → {p.name ?? 'removed device'}</span>
				<span class="bold">{p.payload.title}</span><span class="muted">{p.payload.body}</span>
				<span class="faint">{ago(p.created_at)}</span>
				{#if p.last_error}<span class="faint">{p.last_error}</span>{/if}
			</div>
		{:else}
			<p class="small faint">No pushes yet. Post in a team chat or change an event as a coach.</p>
		{/each}
	</section>

	<section class="card pad stack">
		<h2>Reseed demo data</h2>
		<p class="small muted">
			Wipes everything and loads the demo data again, with every date relative to right now: this week's practices and games,
			live games, tonight's ticketed homecoming, dues coming due. Accounts testers created are deleted and everyone is signed out
			(reopen the mobile apps to sign in again). Takes about {data.deployed ? 'a minute or two' : '15 seconds'}.
		</p>
		<form
			method="POST"
			action="?/reset"
			use:enhance={({ cancel }) => {
				if (!confirm('Delete all data on this server and reload the demo data?')) return cancel();
				resetting = true;
				progress = null;
				return async ({ result }) => {
					if (result.type === 'success' || (result.type === 'failure' && result.status === 409)) void follow();
					else resetting = false;
				};
			}}
		>
			<button class="danger" disabled={resetting}>{resetting ? 'Reseeding…' : 'Reseed demo data'}</button>
		</form>
		{#if resetting && progress?.running}<p class="small muted">Working… {progress.seconds ?? 0}s</p>{/if}
		{#if progress && !progress.running && !progress.error}<p class="small"><span class="badge ok">Done</span> in {progress.seconds}s. <a href="/login?next=/dev">Sign in again</a> (every password is <code class="inline">{data.password}</code>).</p>{/if}
		{#if progress?.error}<div class="error-box">Reseed failed: {progress.error}</div>{/if}
		{#if form?.message}<div class="error-box">{form.message}</div>{/if}
	</section>
</div>

<style>
	table { border-collapse: collapse; }
	td { padding: 4px 12px 4px 0; vertical-align: top; }
	.mail { border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
	.mail-head { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 0; text-align: left; }
	pre { white-space: pre-wrap; font-size: 0.8rem; background: var(--surface-2); padding: 10px; border-radius: var(--radius-sm); margin: 0; }
	.push { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; }
</style>
