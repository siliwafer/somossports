<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { ago } from '#lib/format.ts';

	let { data, form } = $props();
	let open = $state<number | null>(null);
	let resetting = $state(false);

	// New emails and pushes show up without reloading.
	onMount(() => {
		const t = setInterval(() => invalidateAll(), 3000);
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
		['ref.olivia', 'Referee: has a request waiting for a yes']
	];
</script>

<svelte:head><title>Test tools · Somos Sports</title></svelte:head>

<div class="stack dev" style="gap:18px; max-width:900px; margin:0 auto; padding:16px">
	<div class="page-head">
		<h1>Test tools</h1>
		<span class="badge warn">Development only</span>
	</div>
	<p class="muted small">Nothing here exists on a deployed server. Emails and pushes below were not really sent: open the links from here instead.</p>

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
		<h2>Start over</h2>
		<p class="small muted">Puts back the demo families, teams, games and chats. Everything else is deleted, including accounts testers created, and everyone is signed out (reopen the mobile apps to sign in again).</p>
		<form
			method="POST"
			action="?/reset"
			use:enhance={({ cancel }) => {
				if (!confirm('Delete all data and reload the demo data?')) return cancel();
				resetting = true;
				return async ({ update }) => {
					await update();
					resetting = false;
				};
			}}
		>
			<button class="danger" disabled={resetting}>{resetting ? 'Resetting…' : 'Reset demo data'}</button>
		</form>
		{#if form?.reset}<p class="small"><span class="badge ok">Done</span> Demo data reloaded. <a href="/login">Sign in</a></p>{/if}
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
