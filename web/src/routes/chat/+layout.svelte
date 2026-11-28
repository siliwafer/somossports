<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { since } from '#lib/format.ts';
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
		for (const [k, v] of teams) teams.set(k, v.toSorted((a, b) => order[a.kind] - order[b.kind]));
		const latest = (cs: Channel[]) => Math.max(0, ...cs.map((c) => (c.lastMessage ? Date.parse(c.lastMessage.createdAt) : 0)));
		// Teams with something unread first, then the most recently active.
		const sorted = [...teams.entries()].sort(([, a], [, b]) => Number(unreadOf(b) > 0) - Number(unreadOf(a) > 0) || latest(b) - latest(a));
		return { teams: sorted, direct: direct.toSorted((a, b) => (b.lastMessage?.createdAt ?? '').localeCompare(a.lastMessage?.createdAt ?? '')) };
	});
	const icon = { team: 'teams', parents: 'parents', announcements: 'megaphone', direct: 'chat', org: 'trophy' } as const;
	/** Who is in each room, which the room's name alone doesn't say. */
	const audience = { announcements: 'Coaches post · everyone reads', team: 'Players 13+, parents and coaches', parents: 'Parents and coaches only', direct: 'Private', org: 'Coaches and league staff' } as const;
	const order = { org: -1, announcements: 0, team: 1, parents: 2, direct: 3 } as const;
	let showing = $state<'teams' | 'direct'>('teams');
	$effect(() => {
		// Opening a private conversation from a link shows the Private side.
		const c = data.channels.find((x) => x.id === openId);
		if (c) showing = c.kind === 'direct' ? 'direct' : 'teams';
	});
	const unreadOf = (cs: Channel[]) => cs.reduce((n, c) => n + c.unread, 0);
	const teamUnread = $derived(unreadOf(data.channels.filter((c) => c.kind !== 'direct')));
	const directUnread = $derived(unreadOf(groups.direct));
	/** The family's kids on a team, for the coloured tag beside its name. */
	const kidsOn = (teamName: string) => {
		const team = data.teams.find((t) => t.name === teamName);
		return team ? (data.household?.players ?? []).filter((p) => team.myPlayerIds.includes(p.id)) : [];
	};
	const preview = (c: Channel) => c.lastMessage ? `${c.lastMessage.senderName ? c.lastMessage.senderName.split(' ')[0] + ': ' : ''}${c.lastMessage.body}` : tr("No messages yet");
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

<svelte:head><title>{tr("Chat · Somos Sports")}</title></svelte:head>

{#snippet room(c: Channel)}
	<a href="/chat/{c.id}" class="item" class:on={openId === c.id} class:unread={c.unread > 0}>
		<span class="ic {c.kind}"><Icon name={icon[c.kind]} size={20} /></span>
		<span class="grow body">
			<span class="row between top"><span class="name ellipsis">{c.name}</span>{#if c.lastMessage}<span class="when">{since(c.lastMessage.createdAt)}</span>{/if}</span>
			{#if c.kind === 'direct'}
				{#if c.members?.some((m) => m.reason === 'guardian_copy')}<span class="who"><Icon name="shield" size={12} /> {tr("Guardian included")}</span>{/if}
			{:else}
				<span class="who">{tr(audience[c.kind])}</span>
			{/if}
			<span class="row between last"><span class="ellipsis" class:none={!c.lastMessage}>{preview(c)}</span>{#if c.unread}<span class="count-dot">{c.unread}</span>{/if}</span>
		</span>
	</a>
{/snippet}

<div class="chat" class:open={!!openId}>
	<aside class="list">
		<header class="page-head">
			<div>
				<span class="kicker">{groups.teams.length === 1 ? tr("1 team") : tr("{0} teams", [groups.teams.length])}{teamUnread + directUnread ? ` · ${tr("{0} new", [teamUnread + directUnread])}` : ''}</span>
				<h1>{tr("Chat")}</h1>
			</div>
			<div class="actions">
				<a class="icon-btn" href="/chat/reports" aria-label={tr("Reports")} title={tr("Reports")}><Icon name="shieldcheck" size={22} /></a>
				<button class="icon-btn primary" onclick={openPicker} aria-label={tr("New message")} title={tr("New message")}><Icon name="pen" size={21} /></button>
			</div>
		</header>
		<div class="segmented" role="tablist">
			<button role="tab" aria-selected={showing === 'teams'} class:on={showing === 'teams'} onclick={() => (showing = 'teams')}>{tr("Teams")}{#if teamUnread && showing !== 'teams'} <span class="count-dot">{teamUnread}</span>{/if}</button>
			<button role="tab" aria-selected={showing === 'direct'} class:on={showing === 'direct'} onclick={() => (showing = 'direct')}>{tr("Private")}{#if directUnread && showing !== 'direct'} <span class="count-dot">{directUnread}</span>{/if}</button>
		</div>
		<div class="scroll">
			{#if showing === 'teams'}
				{#each groups.teams as [team, channels] (team)}
					<div class="grp">
						<h2 class="ellipsis">{team}</h2>
						{#each kidsOn(team) as k (k.id)}<span class="tag" style="--k:{k.color}">{k.firstName}</span>{/each}
						{#if unreadOf(channels)}<span class="new">{tr("{0} new", [unreadOf(channels)])}</span>{/if}
					</div>
					<div class="card rows">{#each channels as c (c.id)}{@render room(c)}{/each}</div>
				{:else}
					<div class="card empty small">{tr("Join a team on the Me tab and its chat rooms appear here.")}</div>
				{/each}
			{:else}
				{#if groups.direct.length}
					<div class="card rows">{#each groups.direct as c (c.id)}{@render room(c)}{/each}</div>
				{/if}
				<button class="new-dm" onclick={openPicker}><Icon name="plus" size={18} /> {tr("New private message")}</button>
				<p class="small muted note">{tr("Messages between you and people on your teams. When a player under 18 is in a conversation, their parents or guardians are always included.")}</p>
			{/if}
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
	.chat { display: grid; grid-template-columns: 380px minmax(0, 1fr); gap: 24px; height: calc(100vh - 72px); }
	.list { display: flex; flex-direction: column; gap: 18px; min-height: 0; min-width: 0; }
	.scroll { overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding-bottom: 12px; margin: 0 -4px; padding-inline: 4px; }
	.segmented .count-dot { margin-left: 6px; min-width: 20px; height: 20px; font-size: .75rem; }
	.grp { display: flex; align-items: center; gap: 10px; padding: 10px 2px 0; }
	.grp h2 { font-size: 1.4rem; min-width: 0; }
	.new { margin-left: auto; flex: none; font-family: var(--display); font-weight: 700; font-size: .95rem; letter-spacing: .12em; text-transform: uppercase; color: var(--brand-text); }
	.item { display: flex; gap: 14px; align-items: flex-start; padding: 14px; color: var(--text); }
	.item:hover { text-decoration: none; background: color-mix(in srgb, var(--surface-2) 45%, transparent); }
	.item.on { background: var(--surface-2); }
	.rows > .item:first-child { border-radius: var(--radius) var(--radius) 0 0; }
	.rows > .item:last-child { border-radius: 0 0 var(--radius) var(--radius); }
	.rows > .item:only-child { border-radius: var(--radius); }
	.ic { width: 42px; height: 42px; border-radius: 12px; flex: none; display: grid; place-items: center; background: var(--surface-2); color: var(--muted); }
	.ic :global(.icon) { color: var(--text); opacity: .8; }
	.ic.announcements :global(.icon) { color: var(--brand-text); opacity: 1; }
	.body { display: flex; flex-direction: column; gap: 2px; }
	.name { font-weight: 600; font-size: 1.08rem; }
	.when { flex: none; font-size: .88rem; color: var(--muted); }
	.unread .when { color: var(--brand-text); font-weight: 700; }
	.who { font-size: .92rem; color: var(--muted); display: inline-flex; align-items: center; gap: 4px; }
	.last { font-size: .95rem; color: var(--muted); gap: 10px; min-width: 0; }
	.top { min-width: 0; }
	.unread .last { color: var(--text); font-weight: 600; }
	.last .none { color: var(--faint); }
	.last .count-dot { flex: none; }
	.new-dm { align-self: stretch; background: transparent; border: 1.5px dashed var(--border); color: var(--brand-text); padding: 14px; }
	.note { padding: 0 4px; }
	.pane { min-width: 0; display: flex; flex-direction: column; }
	.backdrop { position: fixed; inset: 0; background: rgb(0 0 0 / 0.5); display: grid; place-items: center; z-index: 50; padding: 16px; }
	.modal { width: 100%; max-width: 460px; max-height: 80vh; background: var(--bg); }
	.people { overflow-y: auto; max-height: 45vh; display: flex; flex-direction: column; }
	.person { padding: 10px 4px; border-bottom: 1px solid var(--border); align-items: flex-start; }
	@media (max-width: 820px) {
		.chat { grid-template-columns: minmax(0, 1fr); height: auto; min-height: calc(100vh - 150px); }
		.scroll { overflow: visible; }
		.chat.open .list { display: none; }
		.chat:not(.open) .pane { display: none; }
		.chat.open { height: calc(100dvh - 150px); }
	}
</style>
