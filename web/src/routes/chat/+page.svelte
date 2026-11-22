<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	let { data } = $props();

	$effect(() => {
		const team = page.url.searchParams.get('team');
		const target = team ? data.channels.find((c) => c.teamId === team && c.kind === 'team') : null;
		if (target) goto(`/chat/${target.id}`, { replace: true });
	});
</script>

<div class="card empty" style="height:100%; display:grid; place-items:center">
	<div class="stack" style="align-items:center">
		<span class="faint"><Icon name="chat" size={40} /></span>
		<p class="display" style="font-size:1.5rem">{tr("Pick a conversation")}</p>
		<p class="small faint" style="max-width:340px">{tr("Adults can never message a player under 18 privately. Their parents or guardians are always copied.")}</p>
	</div>
</div>
