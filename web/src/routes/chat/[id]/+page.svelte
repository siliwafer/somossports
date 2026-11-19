<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { dayLabel, dayKey, time } from '#lib/format.ts';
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
			if (!messages.some((x) => x.id === m.id)) {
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

	const label = { team: 'Everyone on the team, including players 13+', parents: 'Parents, guardians and staff only', announcements: 'Only coaches and managers can post', direct: '' };
</script>

<div class="card convo">
	<header class="row between">
		<div class="grow">
			<a href="/chat" class="back small">← All chats</a>
			<h2 class="ellipsis">{ch.kind === 'direct' ? ch.name : `${ch.teamName} · ${ch.name}`}</h2>
			<p class="small muted">
				{#if ch.kind === 'direct'}
					{ch.members?.map((m) => m.name.split(' ')[0] + (m.reason === 'guardian_copy' ? ' (guardian)' : '')).join(', ')}
				{:else}{label[ch.kind]}{/if}
			</p>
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
					<div class="bubble">{m.body}</div>
					<span class="tiny faint">{time(m.createdAt)}</span>
				</div>
			{/if}
		{:else}
			<p class="empty">No messages yet. Say hello.</p>
		{/each}
	</div>
	{#if error}<div class="error-box" style="margin:0 12px">{error}</div>{/if}
	{#if ch.canPost}
		<form class="composer row" onsubmit={send}>
			<input bind:value={draft} placeholder="Message" aria-label="Message" maxlength="4000" />
			<button class="primary" disabled={!draft.trim()}>Send</button>
		</form>
	{:else}
		<p class="small muted composer">{ch.kind === 'announcements' ? 'Only coaches and managers post here.' : 'Messaging is not available on this account.'}</p>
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
	@media (max-width: 820px) { .back { display: inline; } }
</style>
