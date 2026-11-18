<script lang="ts">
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
		<span style="font-size:2rem">💬</span>
		<p>Pick a conversation.</p>
		<p class="small faint" style="max-width:340px">Adults can never message a player under 18 privately. Their parents or guardians are always copied.</p>
	</div>
</div>
