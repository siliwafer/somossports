<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { fileSize } from '#lib/client/attach.ts';
	import { dayLabel } from '#lib/format.ts';
	import type { ChannelInfo } from '#lib/types.ts';

	/** A conversation's info: photos, documents and links people shared, then who's in it. */
	let { channelId, title, onclose }: { channelId: string; title: string; onclose: () => void } = $props();

	let info = $state<ChannelInfo | null>(null);
	let error = $state('');
	let tab = $state<'photos' | 'files' | 'links'>('photos');
	let viewing = $state<string | null>(null);

	$effect(() => {
		const id = channelId;
		info = null;
		api.get<ChannelInfo>(`/channels/${id}/info`)
			.then((i) => {
				info = i;
				// Open on the first kind of thing there is.
				tab = i.photos.length ? 'photos' : i.files.length ? 'files' : i.links.length ? 'links' : 'photos';
			})
			.catch((e) => (error = errorText(e)));
	});
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (viewing ? (viewing = null) : onclose())} />

<aside class="info" aria-label={tr("Chat info")}>
	<header class="row between">
		<h3 class="ellipsis">{title}</h3>
		<button class="icon ghost" aria-label={tr("Close")} onclick={onclose}><Icon name="x" size={18} /></button>
	</header>
	<div class="body">
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if !info && !error}<p class="muted small">{tr("Loading…")}</p>{/if}
		{#if info}
			<div class="tabs row" role="tablist">
				<button role="tab" aria-selected={tab === 'photos'} class:on={tab === 'photos'} onclick={() => (tab = 'photos')}>{tr("Photos")} <span class="faint">{info.photos.length}</span></button>
				<button role="tab" aria-selected={tab === 'files'} class:on={tab === 'files'} onclick={() => (tab = 'files')}>{tr("Documents")} <span class="faint">{info.files.length}</span></button>
				<button role="tab" aria-selected={tab === 'links'} class:on={tab === 'links'} onclick={() => (tab = 'links')}>{tr("Links")} <span class="faint">{info.links.length}</span></button>
			</div>
			{#if tab === 'photos'}
				{#if info.photos.length}
					<div class="grid">
						{#each info.photos as p (p.id)}
							<button class="thumb" onclick={() => (viewing = p.url)} aria-label={tr("Photo from {0}", [p.senderName ?? ''])}><img src={p.url} alt="" loading="lazy" /></button>
						{/each}
					</div>
				{:else}<p class="muted small">{tr("No photos yet.")}</p>{/if}
			{:else if tab === 'files'}
				{#each info.files as f (f.id)}
					<a class="line row" href={f.url} download={f.name}>
						<Icon name="note" size={20} />
						<span class="grow"><span class="ellipsis bold">{f.name}</span><br /><span class="tiny muted">{fileSize(f.size)} · {f.senderName} · {dayLabel(f.createdAt)}</span></span>
						<Icon name="download" size={16} />
					</a>
				{:else}<p class="muted small">{tr("No documents yet.")}</p>{/each}
			{:else}
				{#each info.links as l (l.url)}
					<a class="line row" href={l.path ?? l.url} target={l.path ? undefined : '_blank'} rel={l.path ? undefined : 'noopener noreferrer'} onclick={() => l.path && onclose()}>
						<Icon name={l.path ? 'arrow' : 'link'} size={18} />
						<span class="grow"><span class="ellipsis bold">{l.title}</span><br /><span class="tiny muted ellipsis">{l.path ?? l.url}</span><br /><span class="tiny faint">{l.senderName} · {dayLabel(l.createdAt)}</span></span>
					</a>
				{:else}<p class="muted small">{tr("No links yet.")}</p>{/each}
			{/if}

			<h4 class="members-h">{tr("Members")} <span class="faint">{info.members.length}</span></h4>
			{#each info.members as m (m.id)}
				<div class="line row">
					<span class="avatar">{m.name.split(' ').slice(0, 2).map((w) => w[0]).join('')}</span>
					<span class="grow">{m.name}{#if m.you} <span class="faint">({tr("you")})</span>{/if}{#if m.role}<br /><span class="tiny muted">{m.role}</span>{/if}</span>
				</div>
			{/each}
		{/if}
	</div>
</aside>

{#if viewing}
	<button class="viewer" onclick={() => (viewing = null)} aria-label={tr("Close")}><img src={viewing} alt="" /></button>
{/if}

<style>
	.info { position: absolute; inset: 0 0 0 auto; width: min(380px, 100%); background: var(--surface); border-left: 1px solid var(--border); display: flex; flex-direction: column; z-index: 5; box-shadow: -8px 0 24px rgb(0 0 0 / 0.08); }
	header { padding: 12px 16px; border-bottom: 1px solid var(--border); gap: 8px; }
	h3 { margin: 0; }
	.body { overflow-y: auto; padding: 12px 16px 24px; display: flex; flex-direction: column; gap: 8px; }
	.tabs { gap: 4px; border-bottom: 1px solid var(--border); }
	.tabs button { border: none; background: none; border-bottom: 2px solid transparent; border-radius: 0; padding: 8px 10px; min-height: 0; color: var(--muted); font-weight: 600; }
	.tabs button.on { color: var(--text); border-bottom-color: var(--brand); }
	.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
	.thumb { padding: 0; border: none; aspect-ratio: 1; overflow: hidden; border-radius: 6px; min-height: 0; background: var(--surface-2); }
	.thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.line { padding: 10px 0; border-bottom: 1px solid var(--border); gap: 12px; color: var(--text); align-items: center; min-width: 0; }
	.line .grow { min-width: 0; }
	a.line:hover { text-decoration: none; background: var(--surface-2); }
	.members-h { margin: 18px 0 0; }
	.avatar { width: 34px; height: 34px; border-radius: 50%; background: var(--brand); color: var(--brand-ink); display: grid; place-items: center; font-weight: 700; font-size: .8rem; flex: none; }
	.viewer { position: fixed; inset: 0; background: rgb(0 0 0 / 0.85); display: grid; place-items: center; z-index: 50; border: none; border-radius: 0; padding: 24px; }
	.viewer img { max-width: 100%; max-height: 100%; object-fit: contain; }
</style>
