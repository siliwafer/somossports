<script lang="ts">
	import { tr, familyName } from '#lib/i18n/index.svelte.ts';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import VideoPlayer from '#lib/components/VideoPlayer.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import ReportDialog from '#lib/components/ReportDialog.svelte';

	let { data } = $props();
	const p = $derived(data.profile);
	let error = $state('');
	let playing = $state<string | null>(null);

	async function run(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			await invalidateAll();
		} catch (e) {
			error = errorText(e);
		}
	}
</script>

<svelte:head><title>{tr("{0} · Somos Sports", [p.name])}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:760px">
	<a href="/me" class="back">{tr("← Me")}</a>
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:4px">
		<h1>{p.name}</h1>
		<p class="muted small">{familyName(p.householdName)}{p.isRef ? tr(" · Referee") : ''}</p>
		{#if data.user && p.userId !== data.user.id}<ReportDialog targetKind="user" targetId={p.userId} name={p.name} />{/if}
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#each p.posts as post (post.id)}
		<article class="card pad stack">
			<div class="row between wrap">
				<span class="small muted">{post.eventTitle} · {ago(post.createdAt)}</span>
				<span class="badge {post.visibility === 'public' ? 'accent' : 'brand'}">{post.visibility === 'public' ? tr("Public") : tr("Family")}</span>
			</div>
			{#if post.caption}<p>{post.caption}</p>{/if}
			{#if post.clip.playbackUrl}
				{#if playing === post.id}<VideoPlayer src={post.clip.playbackUrl} />{:else}<button class="play" onclick={() => (playing = post.id)}><Icon name="video" size={28} /> {tr("Play {0}", [post.clip.title ?? tr("clip")])}</button>{/if}
			{/if}
			<div class="row wrap">
				{#if post.clip.downloadUrl}<a class="btn small" href={post.clip.downloadUrl} download><Icon name="download" size={14} /> {tr("Download")}</a>{/if}
				{#if post.mine}
					<button class="small" onclick={() => run(() => api.patch(`/posts/${post.id}`, { visibility: post.visibility === 'public' ? 'family' : 'public' }))}>{(post.visibility === 'public' ? tr("Share with family only") : tr("Make public"))}</button>
					<button class="small ghost danger" onclick={() => confirm(tr("Remove this post?")) && run(() => api.del(`/posts/${post.id}`))}>{tr("Remove")}</button>
				{:else if post.canRemove}
					<button class="small ghost danger" onclick={() => confirm(tr("Take this clip down? It's from your team's video.")) && run(() => api.del(`/posts/${post.id}`))}>{tr("Take down")}</button>
				{/if}
				{#if !post.mine}<ReportDialog targetKind="post" targetId={post.id} />{/if}
			</div>
		</article>
	{:else}
		<div class="card empty">{tr("No clips posted yet. Make a clip from a game video and post it here.")}</div>
	{/each}
</div>

<style>
	.play { width: 100%; aspect-ratio: 16 / 9; background: #111; color: #fff; border-radius: var(--radius-sm); display: flex; align-items: center; justify-content: center; gap: 10px; }
</style>
