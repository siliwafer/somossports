<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';
	import type { FamilyLinkPreview } from '#lib/types.ts';

	/**
	 * A family link a coach sent after importing their roster. Signed out: sign up (the kids
	 * are waiting) or sign in. Signed in: say which imported kid is which of yours, then link.
	 */
	let { data } = $props();
	const code = page.params.code!;
	let preview = $state<FamilyLinkPreview | null>(null);
	let matches = $state<Record<string, string>>({});
	let error = $state('');
	let busy = $state(false);
	let declined = $state(false);

	$effect(() => {
		api
			.get<FamilyLinkPreview>(`/links/${code}`)
			.then((p) => {
				preview = p;
				matches = Object.fromEntries(p.players.map((k) => [k.id, p.suggested[k.id] ?? '']));
			})
			.catch((e) => (error = errorText(e)));
	});

	const names = (ps: { firstName: string }[]) => ps.map((p) => p.firstName).join(' & ');
	const subtitle = $derived(preview && preview.players.length ? tr('{0} added {1} to the team', [preview.from || tr('The coach'), names(preview.players)]) : '');
	const age = (birthdate: string) => {
		if (!birthdate) return '';
		const b = new Date(birthdate);
		const n = new Date();
		return String(n.getFullYear() - b.getFullYear() - (n < new Date(n.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0));
	};
	const taken = (kidId: string, mine: string) => Object.entries(matches).some(([k, v]) => k !== kidId && v === mine);

	async function link() {
		busy = true;
		error = '';
		try {
			const body = { matches: Object.fromEntries(Object.entries(matches).map(([k, v]) => [k, v || null])) };
			const res = await api.post<{ teamId: string }>(`/links/${code}/accept`, body);
			await goto(`/teams/${res.teamId}`, { refreshAll: true });
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	async function decline() {
		if (!confirm(tr('Tell the coach these aren’t your kids?'))) return;
		busy = true;
		error = '';
		try {
			await api.post(`/links/${code}/decline`, {});
			declined = true;
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{tr("Link your family · Somos Sports")}</title></svelte:head>

{#snippet body()}
	<div class="stack">
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if !preview}
			{#if !error}<p class="muted">{tr("Loading…")}</p>{/if}
		{:else if declined}
			<p>{tr("Thanks. We’ve let the coach know.")}</p>
			<a class="btn" href="/">{tr("Done")}</a>
		{:else if preview.status === 'linked'}
			{#if preview.linkedToYou}
				<p>{tr("Your family is linked to {0}.", [preview.teamName])}</p>
				<a class="btn btn-primary" href="/teams/{preview.teamId}">{tr("Go to the team")}</a>
			{:else}
				<p>{tr("Someone already linked this family. If they’re yours too, ask them to invite you from Family.")}</p>
			{/if}
		{:else if !data.user}
			<p class="muted">{tr("Create your login to see the schedule, RSVP and chat with the team. {0} will already be there.", [names(preview.players)])}</p>
			<a class="btn btn-primary" href="/signup?invite={code}">{tr("Create your account")}</a>
			<a class="btn" href="/login?next=/link/{code}">{tr("I already have an account")}</a>
		{:else if !preview.canLink}
			<p>{preview.blockedReason ?? tr("Ask a parent or guardian to open this link and link the family.")}</p>
		{:else if !preview.yours.length}
			<p class="muted">{tr("These players will be added to your family:")}</p>
			<ul class="list">
				{#each preview.players as k (k.id)}<li class="row"><span class="grow bold">{k.firstName} {k.lastName}</span>{#if k.birthdate}<span class="faint small">{tr("age {0}", [age(k.birthdate)])}</span>{/if}</li>{/each}
			</ul>
			<button class="primary" disabled={busy} onclick={link}>{busy ? tr("Linking…") : tr("Add to my family")}</button>
			<button class="small ghost" disabled={busy} onclick={decline}>{tr("These aren’t my kids")}</button>
		{:else}
			<p class="muted">{tr("Is each player already in your family? Pick them so you don’t end up with two of the same kid.")}</p>
			{#each preview.players as k (k.id)}
				<label class="field card pad" style="padding:10px 14px">
					<span class="bold">{k.firstName} {k.lastName}{#if k.birthdate}<span class="faint small"> · {tr("age {0}", [age(k.birthdate)])}</span>{/if}</span>
					<select bind:value={matches[k.id]}>
						<option value="">{tr("Add as a new player")}</option>
						{#each preview.yours as m (m.id)}<option value={m.id} disabled={taken(k.id, m.id)}>{tr("This is {0}", [`${m.firstName} ${m.lastName}`.trim()])}</option>{/each}
					</select>
				</label>
			{/each}
			<button class="primary" disabled={busy} onclick={link}>{busy ? tr("Linking…") : tr("Link to my family")}</button>
			<button class="small ghost" disabled={busy} onclick={decline}>{tr("These aren’t my kids")}</button>
		{/if}
	</div>
{/snippet}

{#if data.user}
	<!-- Signed in: a page in the app rather than the sign-in screen. -->
	<div class="stack" style="gap:14px; max-width:560px">
		<div>
			<span class="kicker">{tr("Link your family")}</span>
			<h1>{preview ? preview.teamName : tr("Link your family")}</h1>
			{#if subtitle}<p class="muted">{subtitle}</p>{/if}
		</div>
		{@render body()}
	</div>
{:else}
	<AuthFrame title={preview ? preview.teamName : tr("Link your family")} {subtitle}>
		{@render body()}
	</AuthFrame>
{/if}
