<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { tick, untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { dayLabel, dayKey, time } from '#lib/format.ts';
	import Icon from '#lib/components/Icon.svelte';
	import type { Message } from '#lib/types.ts';

	let { data } = $props();
	let messages = $state<Message[]>([]);
	let draft = $state('');
	let error = $state('');
	let scroller: HTMLDivElement | undefined = $state();

	const me = $derived(data.user!.id);
	const ch = $derived(data.channel);

	async function toBottom() {
		await tick();
		scroller?.scrollTo({ top: scroller.scrollHeight });
	}

	function markRead() {
		const last = messages.at(-1);
		if (last) api.post(`/channels/${ch.id}/read`, { seq: last.seq }).then(() => invalidate('app:channels')).catch(() => {});
	}

	$effect(() => {
		// Re-run only when the conversation (page data) changes.
		const initial = data.messages;
		const channelId = data.channel.id;
		untrack(() => {
			messages = initial;
			toBottom();
			markRead();
		});
		const source = new EventSource(`/api/v1/channels/${channelId}/stream`);
		source.addEventListener('message', (e) => {
			const m: Message = JSON.parse((e as MessageEvent).data);
			if (messages.some((x) => x.id === m.id)) {
				// An update to one we have (e.g. its sender removed it).
				messages = messages.map((x) => (x.id === m.id ? m : x));
			} else {
				messages = [...messages, m];
				toBottom();
				markRead();
			}
		});
		return () => source.close();
	});

	async function send(e: SubmitEvent) {
		e.preventDefault();
		const body = draft.trim();
		if (!body) return;
		draft = '';
		error = '';
		try {
			const m = await api.post<Message>(`/channels/${ch.id}/messages`, { body });
			if (!messages.some((x) => x.id === m.id)) messages = [...messages, m];
			toBottom();
		} catch (err) {
			error = errorText(err);
			draft = body;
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
		<div class="grow">
			<a href="/chat" class="back small">{tr("← All chats")}</a>
			<h2 class="ellipsis">{ch.kind === 'direct' ? ch.name : `${ch.teamName} · ${ch.name}`}</h2>
			<p class="small muted">
				{#if ch.kind === 'direct'}
					{ch.members?.map((m) => m.name.split(' ')[0] + (m.reason === 'guardian_copy' ? ' (guardian)' : '')).join(', ')}
				{:else}{label[ch.kind]}{/if}
			</p>
			{#if ch.notice}<p class="notice small"><Icon name="shield" size={14} /> {ch.notice}</p>{/if}
		</div>
	</header>
	<div class="msgs" bind:this={scroller}>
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
							<div class="bubble">{m.body}</div>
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
		<form class="composer row" onsubmit={send}>
			<input bind:value={draft} placeholder={tr("Message")} aria-label={tr("Message")} maxlength="4000" />
			<button class="primary" disabled={!draft.trim()}>{tr("Send")}</button>
		</form>
	{:else}
		<p class="small muted composer">{ch.kind === 'announcements' ? tr("Only coaches and managers post here.") : tr("Messaging is not available on this account.")}</p>
	{/if}
</div>

<style>
	.convo { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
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
