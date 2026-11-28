<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto, invalidateAll } from '$app/navigation';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import type { MyRoles, Role } from '#lib/types.ts';

	let { data } = $props();

	const CHOICES: { id: Role; title: string; detail: string; icon: IconName }[] = [
		{ id: 'parent', title: tr("I’m a parent or guardian"), detail: tr("Schedules, RSVPs, rides and payments for my kids"), icon: 'family' },
		{ id: 'player', title: tr("I play"), detail: tr("Rec leagues, pickup teams, subbing for teams that are short"), icon: 'me' },
		{ id: 'coach', title: tr("I coach or manage a team"), detail: tr("Schedule, roster, dues, live scores"), icon: 'teams' },
		{ id: 'ref', title: tr("I ref"), detail: tr("See my games and answer requests from leagues"), icon: 'whistle' },
		{ id: 'organizer', title: tr("I run a league or rec center"), detail: tr("Divisions, brackets, fields, refs, registration fees"), icon: 'trophy' }
	];

	let picked = $state<Role[]>(data.roles?.picked ?? []);
	let saved = $state<MyRoles | null>(null);
	let error = $state('');
	let busy = $state(false);

	const toggle = (r: Role) => (picked = picked.includes(r) ? picked.filter((x) => x !== r) : [...picked, r]);

	async function save() {
		error = '';
		busy = true;
		try {
			saved = await api.put<MyRoles>('/me/roles', { roles: picked });
			await invalidateAll();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{tr("Welcome · Somos Sports")}</title></svelte:head>

<div class="wrap">
	<Logo size={30} />
	{#if !saved}
		<h1>{tr("What brings you here?")}</h1>
		<p class="muted">{tr("Pick all that fit. Somos Sports puts what you need first, and you can change this anytime in Settings.")}</p>
		{#if error}<div class="error-box">{error}</div>{/if}
		<div class="choices">
			{#each CHOICES as c (c.id)}
				<button class="choice" class:on={picked.includes(c.id)} aria-pressed={picked.includes(c.id)} onclick={() => toggle(c.id)}>
					<span class="ic"><Icon name={c.icon} size={22} /></span>
					<span class="grow"><span class="bold">{c.title}</span><br /><span class="small muted">{c.detail}</span></span>
					<span class="tick">{#if picked.includes(c.id)}<Icon name="check" size={18} />{/if}</span>
				</button>
			{/each}
		</div>
		<button class="primary big" disabled={!picked.length || busy} onclick={save}>{tr("Continue")}</button>
	{:else}
		<h1>{tr("You’re set. Here’s where to start.")}</h1>
		<div class="card">
			{#each saved.setup as s (s.id)}
				<a class="step" href={s.href} class:done={s.done}>
					<span class="box">{#if s.done}<Icon name="check" size={16} />{/if}</span>
					<span class="grow"><span class="bold">{s.title}</span><br /><span class="small muted">{s.detail}</span></span>
					<span class="faint">›</span>
				</a>
			{/each}
		</div>
		<button class="primary big" onclick={() => goto('/today')}>{tr("Go to Today")}</button>
	{/if}
</div>

<style>
	.wrap { max-width: 560px; margin: 0 auto; padding: 40px 16px 80px; display: flex; flex-direction: column; gap: 16px; }
	h1 { font-size: 2rem; margin-top: 12px; }
	.choices { display: flex; flex-direction: column; gap: 10px; }
	.choice { text-transform: none; letter-spacing: normal; font-family: var(--body); font-weight: 400; display: flex; align-items: center; gap: 14px; text-align: left; padding: 14px 16px; border-radius: var(--radius); background: var(--surface); border: 2px solid var(--border); color: var(--text); font: inherit; }
	.choice.on { border-color: var(--brand); background: color-mix(in srgb, var(--brand) 8%, var(--surface)); }
	.ic { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); flex: none; }
	.tick { width: 26px; height: 26px; border-radius: 50%; border: 2px solid var(--border); display: grid; place-items: center; flex: none; color: var(--brand-ink); }
	.on .tick { background: var(--brand); border-color: var(--brand); }
	.big { padding: 14px; font-size: 1.05rem; }
	.step { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--border); color: var(--text); }
	.step:last-child { border-bottom: none; }
	.step:hover { text-decoration: none; background: var(--surface-2); }
	.step.done .bold { text-decoration: line-through; color: var(--muted); }
	.box { width: 22px; height: 22px; border-radius: 6px; border: 2px solid var(--border); display: grid; place-items: center; flex: none; }
	.done .box { background: var(--ok); border-color: var(--ok); color: #fff; }
</style>
