<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import Logo from '#lib/components/Logo.svelte';
	import VideoPlayer from '#lib/components/VideoPlayer.svelte';

	let { data } = $props();
	const p = $derived(data.profile);
	const grad = $derived(p.gradDate ? new Date(`${p.gradDate.slice(0, 7)}-01T12:00:00`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' }) : null);
	let playing = $state<string | null>(null);
</script>

<svelte:head>
	<title>{tr("{0} {1} · Player profile", [p.firstName, p.lastName])}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="pub">
	<header>
		<div class="inner row">
			{#if p.photoUrl}<img class="photo" src={p.photoUrl} alt="" />{:else}<span class="photo initials">{p.firstName[0]}{p.lastName[0]}</span>{/if}
			<div class="stack" style="gap:6px">
				<span class="kicker">{tr("Player profile for {0}", [p.recipientName])}</span>
				<h1>{p.firstName} {p.lastName}</h1>
				<div class="facts">
					{#if p.school}<span>{p.school}</span>{/if}
					{#if grad}<span>{tr("Class of {0}", [grad])}</span>{/if}
					{#if p.gpa != null}<span>{tr("{0} GPA", [p.gpa.toFixed(2)])}</span>{/if}
				</div>
			</div>
		</div>
	</header>
	<main class="inner stack" style="gap:18px">
		{#if p.note}<div class="card pad note">{p.note}</div>{/if}
		{#if p.email || p.phone || p.instagram}
			<section class="card pad row wrap" style="gap:16px">
				{#if p.email}<a href="mailto:{p.email}">{p.email}</a>{/if}
				{#if p.phone}<a href="tel:{p.phone}">{p.phone}</a>{/if}
				{#if p.instagram}<a href="https://www.instagram.com/{p.instagram}/" target="_blank" rel="noopener noreferrer">Instagram @{p.instagram}</a>{/if}
			</section>
		{/if}
		{#each p.teams as t}
			<section class="card pad stack">
				<div class="row between wrap">
					<h2>{t.name}</h2>
					<span class="small muted">{t.sport} · {t.season}{t.jersey ? ` · #${t.jersey}` : ''}{t.position ? ` · ${t.position}` : ''}</span>
				</div>
				{#if t.totals.length || t.games}
					<div class="stats">
						{#if t.games != null}<div><span class="display-num">{t.games}</span><span>{tr("Games")}</span></div>{/if}
						{#each t.totals as s}<div><span class="display-num">{s.value}</span><span>{tr(s.label)}</span></div>{/each}
					</div>
				{/if}
			</section>
		{/each}
		{#if p.clips.length}
			<section class="stack">
				<h2>{tr("Highlights")}</h2>
				<div class="clips">
					{#each p.clips as c (c.id)}
						<div class="card clip">
							{#if playing === c.id && c.playbackUrl}
								<VideoPlayer src={c.playbackUrl} autoplay />
							{:else}
								<button class="poster" onclick={() => (playing = c.id)} disabled={!c.playbackUrl}>▶</button>
							{/if}
							<div class="pad-sm"><b>{c.title}</b><br /><span class="small muted">{tr(c.label)} · {new Date(c.date).toLocaleDateString()}</span></div>
						</div>
					{/each}
				</div>
			</section>
		{/if}
		<p class="tiny faint">{tr("Shared privately through Somos Sports. This link stops working {0}.", [new Date(p.expiresAt).toLocaleDateString()])}</p>
		<div class="row"><Logo /></div>
	</main>
</div>

<style>
	.pub { min-height: 100vh; background: var(--bg); }
	header { background: var(--surface); border-bottom: 1px solid var(--border); padding: 28px 16px; }
	.inner { max-width: 820px; margin: 0 auto; padding: 0 16px; }
	header .row { gap: 18px; align-items: center; }
	main { padding-top: 24px; padding-bottom: 48px; }
	.photo { width: 96px; height: 96px; border-radius: 50%; object-fit: cover; flex: none; }
	.initials { display: grid; place-items: center; background: var(--surface-2); font-weight: 700; font-size: 2rem; }
	.facts { display: flex; flex-wrap: wrap; gap: 8px 16px; color: var(--muted); }
	.note { white-space: pre-wrap; }
	.stats { display: flex; flex-wrap: wrap; gap: 18px; }
	.stats div { display: flex; flex-direction: column; }
	.stats span:last-child { font-size: .8rem; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
	.clips { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
	.clip { overflow: hidden; }
	.poster { width: 100%; aspect-ratio: 16/9; font-size: 2rem; background: #111; color: white; border: none; }
	.pad-sm { padding: 10px 12px; }
</style>
