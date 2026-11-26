<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import type { Snippet } from 'svelte';
	import Logo from './Logo.svelte';
	let { title, subtitle = '', children }: { title: string; subtitle?: string; children: Snippet } = $props();
</script>

<div class="frame">
	<aside class="pitch">
		<!-- Chalk markings of half a pitch, drawn behind the headline. -->
		<svg class="lines" viewBox="0 0 400 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
			<g fill="none" stroke="currentColor" stroke-width="2">
				<rect x="20" y="20" width="360" height="560" />
				<line x1="20" y1="300" x2="380" y2="300" />
				<circle cx="200" cy="300" r="60" />
				<rect x="100" y="20" width="200" height="90" />
				<rect x="150" y="20" width="100" height="36" />
				<path d="M160 110a45 45 0 0 0 80 0" />
				<rect x="100" y="490" width="200" height="90" />
				<rect x="150" y="544" width="100" height="36" />
				<path d="M160 490a45 45 0 0 1 80 0" />
			</g>
			<circle cx="200" cy="300" r="3" fill="currentColor" />
		</svg>
		<a class="brand" href="/"><Logo size={34} /></a>
		<p class="slogan">{tr("Every kid.")}<br />{tr("Every game.")}<br /><em>{tr("One calendar.")}</em></p>
		<p class="sub">{tr("Schedules, rosters, scores and team chat for families, players, coaches, refs and leagues.")}</p>
	</aside>
	<main class="side">
		<div class="box">
			<h1>{title}</h1>
			{#if subtitle}<p class="muted" style="margin:10px 0 24px">{subtitle}</p>{:else}<div style="height:22px"></div>{/if}
			{@render children()}
		</div>
	</main>
</div>

<style>
	.frame { min-height: 100vh; display: grid; grid-template-columns: minmax(320px, 5fr) 6fr; }
	.pitch {
		position: relative; overflow: hidden;
		display: flex; flex-direction: column; justify-content: space-between; gap: 24px;
		padding: 36px 40px;
		color: #ffffff;
		/* Midnight, with kit stripes fading in from the right */
		background: #0a0d15;
		isolation: isolate;
	}
	.lines { display: none; }
	.pitch::after {
		content: ''; position: absolute; z-index: -1; inset: 0 0 0 30%;
		background: repeating-linear-gradient(115deg, transparent 0 28px, #191f32 28px 54px);
		-webkit-mask-image: linear-gradient(to right, transparent, #000 50%); mask-image: linear-gradient(to right, transparent, #000 50%);
	}
	.brand { position: relative; color: inherit; }
	.brand:hover { text-decoration: none; }
	.slogan {
		position: relative;
		font-family: var(--display); font-weight: 800; font-style: italic; text-transform: uppercase;
		font-size: clamp(3rem, 6vw, 5rem); line-height: .9; letter-spacing: -.005em;
	}
	.slogan em { font-style: italic; color: #8296ff; }
	.sub { position: relative; max-width: 30ch; color: #8b93a5; }
	.side { display: grid; place-items: center; padding: 40px 24px; }
	.box { width: 100%; max-width: 400px; }

	@media (max-width: 760px) {
		.frame { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
		.pitch { padding: 20px 20px 22px; gap: 14px; }
		.slogan { font-size: 2.4rem; }
		.slogan br { display: none; }
		.sub { display: none; }
		.side { place-items: start center; padding: 28px 20px 40px; }
	}
</style>
