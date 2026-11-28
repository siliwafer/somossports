<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { tick, untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { dayLabel, dayKey, time } from '#lib/format.ts';
	import Icon from '#lib/components/Icon.svelte';
	import ChatInfo from '#lib/components/ChatInfo.svelte';
	import { ACCEPT, fileSize, linkify, readFiles, type Pending } from '#lib/client/attach.ts';
	import { page } from '$app/state';
	import type { Message } from '#lib/types.ts';

	let { data } = $props();
	let messages = $state<Message[]>([]);
	let draft = $state('');
	let error = $state('');
	let scroller: HTMLDivElement | undefined = $state();
	let pending = $state<Pending[]>([]);
	let picker: HTMLInputElement | undefined = $state();
	let sending = $state(false);
	let showInfo = $state(false);
	let viewing = $state<string | null>(null);

	async function pick(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		if (!input.files?.length) return;
		try {
			pending = [...pending, ...(await readFiles(input.files))].slice(0, 10);
		} catch (err) {
			error = errorText(err);
		}
		input.value = '';
	}

	const me = $derived(data.user!.id);
	const ch = $derived(data.channel);

	async function toBottom() {
		await tick();
		scroller?.scrollTo({ top: scroller.scrollHeight });
	}

	/** Photos load after the scroll to the bottom; keep the newest message in view if we were already there. */
	function keepAtBottom(e: Event) {
		if (!scroller) return;
		const h = (e.currentTarget as HTMLImageElement).height;
		if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < h + 120) scroller.scrollTo({ top: scroller.scrollHeight });
	}

	function markRead() {
		const last = messages.at(-1);
		if (last) api.post(`/channels/${ch.id}/read`, { seq: last.seq }).then(() => invalidate('app:channels')).catch(() => {});
	}

	// Marking messages read refreshes the chat list (the layout), which hands this page a new
	// `data` object. Deriving these keeps that from resetting the conversation to what was
	// loaded when it opened (newer messages vanished until a reload): they only change when the
	// page itself loads a different conversation.
	const initialMessages = $derived(data.messages);
	const channelId = $derived(data.channel.id);

	$effect(() => {
		// Re-run only when the conversation (page data) changes.
		const initial = initialMessages;
		const id = channelId;
		untrack(() => {
			messages = initial;
			noOlder = initial.length < 100;
			toBottom();
			markRead();
		});
		const source = new EventSource(`/api/v1/channels/${id}/stream`);
		const take = (m: Message) => {
			if (messages.some((x) => x.id === m.id)) {
				// An update to one we have (e.g. its sender removed it).
				messages = messages.map((x) => (x.id === m.id ? m : x));
			} else {
				messages = [...messages, m].sort((a, b) => a.seq - b.seq);
				toBottom();
				markRead();
			}
		};
		source.addEventListener('message', (e) => take(JSON.parse((e as MessageEvent).data)));
		// After a dropped connection (sleep, network change), fetch what arrived while it was down.
		let opened = false;
		source.addEventListener('open', () => {
			if (opened) {
				const last = messages.at(-1)?.seq ?? 0;
				api.get<Message[]>(`/channels/${id}/messages?after=${last}&limit=200`).then((list) => list.forEach(take)).catch(() => {});
			}
			opened = true;
		});
		return () => source.close();
	});

	/** Older messages, when scrolled to the top (keeping your place). */
	let loadingOlder = $state(false);
	let noOlder = $state(false);
	async function older() {
		if (loadingOlder || noOlder || !messages.length || !scroller) return;
		loadingOlder = true;
		const before = scroller.scrollHeight;
		try {
			const list = await api.get<Message[]>(`/channels/${ch.id}/messages?before=${messages[0].seq}&limit=50`);
			if (list.length < 50) noOlder = true;
			messages = [...list.filter((m) => !messages.some((x) => x.id === m.id)), ...messages];
			await tick();
			scroller.scrollTop += scroller.scrollHeight - before;
		} catch {
			// Try again on the next scroll.
		} finally {
			loadingOlder = false;
		}
	}

	async function send(e: SubmitEvent) {
		e.preventDefault();
		const body = draft.trim();
		const files = pending;
		if ((!body && !files.length) || sending) return;
		draft = '';
		pending = [];
		error = '';
		sending = true;
		try {
			const m = await api.post<Message>(`/channels/${ch.id}/messages`, { body, attachments: files.map((f) => ({ name: f.name, data: f.data })) });
			if (!messages.some((x) => x.id === m.id)) messages = [...messages, m];
			toBottom();
		} catch (err) {
			error = errorText(err);
			draft = body;
			pending = files;
		} finally {
			sending = false;
		}
	}

	let menu = $state<string | null>(null);
	async function remove(m: Message) {
		menu = null;
		if (!confirm(tr("Remove this message for everyone?"))) return;
		try {
			await api.del(`/messages/${m.id}`);
			messages = messages.map((x) => (x.id === m.id ? { ...x, body: '', deleted: true } : x));
		} catch (err) {
			error = errorText(err);
		}
	}
	async function report(m: Message) {
		menu = null;
		const reason = prompt(tr("What’s wrong with this message? It goes to the people responsible for this conversation."));
		if (!reason?.trim()) return;
		try {
			await api.post(`/messages/${m.id}/report`, { reason });
			alert(tr("Thanks. It’s been reported."));
		} catch (err) {
			error = errorText(err);
		}
	}

	const label = { team: tr("Everyone on the team, including players 13+"), parents: tr("Parents, guardians and staff only"), announcements: tr("Only coaches and managers can post"), direct: '', org: tr("Coaches and staff across the organization’s leagues") };
</script>

<div class="card convo">
	<header class="row between">
		<div class="grow" style="min-width:0">
			<a href="/chat" class="back small">{tr("← All chats")}</a>
			<h2 class="ellipsis">{ch.kind === 'direct' ? ch.name : `${ch.teamName} · ${ch.name}`}</h2>
			<p class="small muted">
				{#if ch.kind === 'direct'}
					{ch.members?.map((m) => m.name.split(' ')[0] + (m.reason === 'guardian_copy' ? ' (guardian)' : '')).join(', ')}
				{:else}{label[ch.kind]}{/if}
			</p>
			{#if ch.notice}<p class="notice small"><Icon name="shield" size={14} /> {ch.notice}</p>{/if}
		</div>
		<button class="icon ghost info-btn" aria-label={tr("Chat info")} aria-expanded={showInfo} onclick={() => (showInfo = !showInfo)}><Icon name="info" size={20} /></button>
	</header>
	<div class="msgs" bind:this={scroller} onscroll={() => scroller && scroller.scrollTop < 80 && older()}>
		{#if loadingOlder}<div class="day tiny faint">{tr('Loading earlier messages…')}</div>{/if}
		{#each messages as m, i (m.id)}
			{#if i === 0 || dayKey(messages[i - 1].createdAt) !== dayKey(m.createdAt)}
				<div class="day tiny faint">{dayLabel(m.createdAt)}</div>
			{/if}
			{#if m.system}
				<div class="sys small">{m.body}</div>
			{:else}
				<div class="msg" class:mine={m.senderId === me}>
					{#if m.senderId !== me && (i === 0 || messages[i - 1].senderId !== m.senderId)}<span class="tiny bold who">{m.senderName}</span>{/if}
					{#if m.deleted}
						<div class="bubble removed">{tr("Message removed")}</div>
					{:else}
						<div class="bubble-row">
							<div class="stack-tight">
								{#if m.attachments?.some((a) => a.kind === 'photo')}
									<div class="photos" class:many={m.attachments.filter((a) => a.kind === 'photo').length > 1}>
										{#each m.attachments.filter((a) => a.kind === 'photo') as a (a.id)}
											<button class="photo" onclick={() => (viewing = a.url)} aria-label={tr("Open photo")}><img src={a.url} alt="" onload={keepAtBottom} /></button>
										{/each}
									</div>
								{/if}
								{#each m.attachments?.filter((a) => a.kind === 'file') ?? [] as a (a.id)}
									<a class="file row" href={a.url} download={a.name}><Icon name="note" size={18} /><span class="grow ellipsis">{a.name}</span><span class="tiny faint">{fileSize(a.size)}</span></a>
								{/each}
								{#if m.body}
									<div class="bubble">{#each linkify(m.body, page.url.origin) as part, j (j)}{#if part.href}<a href={part.href} target={part.internal ? undefined : '_blank'} rel={part.internal ? undefined : 'noopener noreferrer'}>{part.text}</a>{:else}{part.text}{/if}{/each}</div>
								{/if}
							</div>
							<button class="more" aria-label={tr("Message options")} aria-expanded={menu === m.id} onclick={() => (menu = menu === m.id ? null : m.id)}>⋯</button>
						</div>
						{#if menu === m.id}
							<div class="menu">
								{#if m.senderId === me && !ch.minors}<button class="small ghost" onclick={() => remove(m)}>{tr("Remove")}</button>{/if}
								{#if m.senderId !== me}<button class="small ghost" onclick={() => report(m)}>{tr("Report")}</button>{/if}
								{#if m.senderId === me && ch.minors}<span class="tiny faint">{tr("Messages can’t be removed where players under 18 are in the conversation.")}</span>{/if}
							</div>
						{/if}
					{/if}
					<span class="tiny faint">{time(m.createdAt)}</span>
				</div>
			{/if}
		{:else}
			<p class="empty">{tr("No messages yet. Say hello.")}</p>
		{/each}
	</div>
	{#if error}<div class="error-box" style="margin:0 12px">{error}</div>{/if}
	{#if ch.canPost}
		{#if pending.length}
			<div class="pending row">
				{#each pending as f, i (i)}
					<span class="chip">
						{#if f.preview}<img src={f.preview} alt="" />{:else}<Icon name="note" size={16} />{/if}
						<span class="ellipsis tiny">{f.name}</span>
						<button type="button" class="icon ghost" aria-label={tr("Remove {0}", [f.name])} onclick={() => (pending = pending.filter((_, k) => k !== i))}><Icon name="x" size={14} /></button>
					</span>
				{/each}
			</div>
		{/if}
		<form class="composer row" onsubmit={send}>
			<input type="file" multiple accept={ACCEPT} hidden bind:this={picker} onchange={pick} />
			<button type="button" class="icon ghost" aria-label={tr("Attach a photo or file")} onclick={() => picker?.click()}><Icon name="clip" size={20} /></button>
			<input bind:value={draft} placeholder={tr("Message")} aria-label={tr("Message")} maxlength="4000" />
			<button class="primary" disabled={sending || (!draft.trim() && !pending.length)}>{sending ? tr("Sending…") : tr("Send")}</button>
		</form>
	{:else}
		<p class="small muted composer">{ch.kind === 'announcements' ? tr("Only coaches and managers post here.") : tr("Messaging is not available on this account.")}</p>
	{/if}
	{#if showInfo}<ChatInfo channelId={ch.id} title={ch.kind === 'direct' ? ch.name : `${ch.teamName} · ${ch.name}`} onclose={() => (showInfo = false)} />{/if}
</div>

{#if viewing}
	<button class="viewer" onclick={() => (viewing = null)} aria-label={tr("Close")}><img src={viewing} alt="" /></button>
{/if}

<style>
	.convo { display: flex; flex-direction: column; height: 100%; overflow: hidden; position: relative; }
	.info-btn { flex: none; align-self: flex-start; }
	.stack-tight { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
	.mine .stack-tight { align-items: flex-end; }
	.photos { display: grid; gap: 3px; border-radius: 14px; overflow: hidden; max-width: 280px; }
	.photos.many { grid-template-columns: 1fr 1fr; }
	.photo { padding: 0; border: none; border-radius: 0; min-height: 0; background: var(--surface-2); display: block; }
	.photo img { display: block; width: 100%; max-height: 320px; object-fit: cover; }
	.photos.many .photo img { aspect-ratio: 1; height: 100%; }
	.file { gap: 8px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--text); max-width: 280px; }
	.file:hover { text-decoration: none; background: var(--surface-2); }
	.bubble a { color: inherit; text-decoration: underline; word-break: break-all; }
	.pending { gap: 6px; padding: 8px 12px 0; flex-wrap: wrap; border-top: 1px solid var(--border); }
	.pending + .composer { border-top: none; }
	.chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 4px 3px 6px; border: 1px solid var(--border); border-radius: 10px; max-width: 200px; background: var(--surface-2); }
	.chip img { width: 28px; height: 28px; object-fit: cover; border-radius: 6px; }
	.chip .icon { min-height: 0; padding: 2px; }
	.viewer { position: fixed; inset: 0; background: rgb(0 0 0 / 0.85); display: grid; place-items: center; z-index: 50; border: none; border-radius: 0; padding: 24px; }
	.viewer img { max-width: 100%; max-height: 100%; object-fit: contain; }
	header { padding: 12px 16px; border-bottom: 1px solid var(--border); }
	.back { display: none; }
	.msgs { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 6px; }
	.day { text-align: center; margin: 10px 0 4px; }
	.sys { text-align: center; color: var(--muted); border: 1px dashed var(--border); border-radius: var(--radius-sm); padding: 6px 10px; align-self: center; max-width: 85%; }
	.msg { display: flex; flex-direction: column; align-items: flex-start; max-width: 78%; gap: 2px; }
	.msg.mine { align-self: flex-end; align-items: flex-end; }
	.who { color: var(--muted); margin-left: 6px; }
	.bubble { background: var(--surface); border: 1px solid var(--border); padding: 8px 12px; border-radius: 4px 14px 14px 14px; white-space: pre-wrap; word-break: break-word; }
	.mine .bubble { background: var(--brand); border-color: var(--brand); color: var(--brand-ink); border-radius: 14px 4px 14px 14px; }
	.composer { padding: 12px; border-top: 1px solid var(--border); }
	.notice { display: flex; gap: 6px; align-items: flex-start; margin: 6px 0 0; padding: 6px 10px; background: var(--surface-2); border-radius: var(--radius-sm); color: var(--muted); }
	.bubble-row { display: flex; align-items: center; gap: 4px; }
	.mine .bubble-row { flex-direction: row-reverse; }
	.more { border: none; background: none; color: var(--faint); padding: 2px 6px; min-height: 0; opacity: 0; }
	.msg:hover .more, .more:focus-visible, .more[aria-expanded='true'] { opacity: 1; }
	@media (hover: none) { .more { opacity: 1; } }
	.menu { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
	.removed { font-style: italic; color: var(--muted); background: transparent !important; border-style: dashed !important; color: var(--muted) !important; }
	@media (max-width: 820px) { .back { display: inline; } }
</style>
