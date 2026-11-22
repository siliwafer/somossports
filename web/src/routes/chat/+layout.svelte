<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import type { Channel, Contact } from '#lib/types.ts';

	let { data, children } = $props();
	let picking = $state(false);
	let contacts = $state<Contact[]>([]);
	let chosen = $state<string[]>([]);
	let query = $state('');
	let error = $state('');

	const groups = $derived.by(() => {
		const teams = new Map<string, Channel[]>();
		const direct: Channel[] = [];
		for (const c of data.channels) {
			if (c.kind === 'direct') direct.push(c);
			else teams.set(c.teamName ?? '', [...(teams.get(c.teamName ?? '') ?? []), c]);
		}
		return { teams: [...teams.entries()], direct };
	});
	const icon = { team: 'hash', parents: 'teams', announcements: 'megaphone', direct: 'chat', org: 'trophy' } as const;
	const openId = $derived(page.params.id);
	const anyMinor = $derived(contacts.filter((c) => chosen.includes(c.id)).some((c) => c.tier !== 'adult'));

	async function openPicker() {
		picking = true;
		chosen = [];
		contacts = await api.get<Contact[]>('/contacts');
	}

	async function start() {
		error = '';
		try {
			const ch = await api.post<Channel>('/channels/direct', { userIds: chosen });
			picking = false;
			await goto(`/chat/${ch.id}`, { refreshAll: true });
		} catch (e) {
			error = errorText(e);
		}
	}
</script>

<svelte:head><title>{tr("Chat · TeamLedger")}</title></svelte:head>

<div class="chat" class:open={!!openId}>
	<aside class="card list">
		<div class="row between pad" style="padding:12px 14px">
			<h1 style="font-size:1.25rem">{tr("Chat")}</h1>
			<span class="row" style="gap:6px"><a class="small" href="/chat/reports">{tr("Reports")}</a><button class="small primary" onclick={openPicker}>{tr("New message")}</button></span>
		</div>
		<div class="scroll">
			{#each groups.teams as [team, channels] (team)}
				<div class="section-title grp">{team}</div>
				{#each channels as c (c.id)}
					<a href="/chat/{c.id}" class="item" class:on={openId === c.id}>
						<span class="ic"><Icon name={icon[c.kind]} size={17} /></span>
						<span class="grow">
							<span class="row between"><span class="bold">{c.name}</span>{#if c.lastMessage}<span class="tiny faint">{ago(c.lastMessage.createdAt)}</span>{/if}</span>
							<span class="small muted ellipsis" style="display:block">{c.lastMessage ? `${c.lastMessage.senderName ? c.lastMessage.senderName.split(' ')[0] + ': ' : ''}${c.lastMessage.body}` : tr("No messages yet")}</span>
						</span>
						{#if c.unread}<span class="count">{c.unread}</span>{/if}
					</a>
				{/each}
			{/each}
			{#if groups.direct.length}<div class="section-title grp">{tr("Direct messages")}</div>{/if}
			{#each groups.direct as c (c.id)}
				<a href="/chat/{c.id}" class="item" class:on={openId === c.id}>
					<span class="ic"><Icon name="chat" size={17} /></span>
					<span class="grow">
						<span class="row between"><span class="bold ellipsis">{c.name}</span>{#if c.lastMessage}<span class="tiny faint">{ago(c.lastMessage.createdAt)}</span>{/if}</span>
						<span class="small muted ellipsis" style="display:block">{c.lastMessage?.body ?? tr("No messages yet")}</span>
						{#if c.members?.some((m) => m.reason === 'guardian_copy')}<span class="tiny faint"><Icon name="shield" size={12} /> {tr("Guardian copied")}</span>{/if}
					</span>
					{#if c.unread}<span class="count">{c.unread}</span>{/if}
				</a>
			{/each}
		</div>
	</aside>
	<section class="pane">{@render children()}</section>
</div>

{#if picking}
	<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (picking = false)}>
		<div class="card pad stack modal" role="dialog" aria-label={tr("New message")}>
			<div class="row between"><h2>{tr("New message")}</h2><button class="ghost small" onclick={() => (picking = false)}>{tr("Close")}</button></div>
			{#if error}<div class="error-box">{error}</div>{/if}
			<input placeholder={tr("Search people on your teams")} bind:value={query} />
			<div class="people">
				{#each contacts.filter((c) => c.name.toLowerCase().includes(query.toLowerCase())) as c (c.id)}
					<label class="row person">
						<input type="checkbox" value={c.id} bind:group={chosen} />
						<span class="grow"><span class="bold">{c.name}</span>{#if c.tier === 'teen'}<span class="badge warn" style="margin-left:6px">{tr("Under 18")}</span>{/if}<br /><span class="small muted">{c.relation}</span></span>
					</label>
				{:else}
					<p class="muted small">{tr("No one to message yet.")}</p>
				{/each}
			</div>
			{#if anyMinor}<p class="small badge warn" style="padding:8px 10px">{tr("This includes a player under 18, so their parents or guardians will be copied automatically.")}</p>{/if}
			<button class="primary" disabled={!chosen.length} onclick={start}>{tr("Start conversation")}</button>
		</div>
	</div>
{/if}

<style>
	.chat { display: grid; grid-template-columns: 320px 1fr; gap: 16px; height: calc(100vh - 56px); }
	.list { display: flex; flex-direction: column; overflow: hidden; }
	.scroll { overflow-y: auto; padding: 0 6px 10px; }
	.grp { padding: 12px 10px 4px; }
	.item { position: relative; display: flex; gap: 10px; align-items: flex-start; padding: 10px 10px; border-radius: var(--radius-sm); color: var(--text); }
	.item:hover { background: var(--surface-2); text-decoration: none; }
	.item.on { background: var(--surface-2); }
	.item.on::before { content: ''; position: absolute; left: -6px; top: 8px; bottom: 8px; width: 3px; background: var(--accent); }
	.ic { width: 22px; display: grid; place-items: center; color: var(--muted); padding-top: 1px; }
	.count { background: var(--accent); color: var(--accent-ink); border-radius: 3px; font-family: var(--display); font-size: .85rem; font-weight: 700; line-height: 1; padding: 2px 6px; align-self: center; }
	.pane { min-width: 0; display: flex; flex-direction: column; }
	.backdrop { position: fixed; inset: 0; background: rgb(0 0 0 / 0.4); display: grid; place-items: center; z-index: 50; padding: 16px; }
	.modal { width: 100%; max-width: 460px; max-height: 80vh; }
	.people { overflow-y: auto; max-height: 45vh; display: flex; flex-direction: column; }
	.person { padding: 8px 4px; border-bottom: 1px solid var(--border); align-items: flex-start; }
	@media (max-width: 820px) {
		.chat { grid-template-columns: 1fr; height: calc(100vh - 150px); }
		.chat.open .list { display: none; }
		.chat:not(.open) .pane { display: none; }
	}
</style>
