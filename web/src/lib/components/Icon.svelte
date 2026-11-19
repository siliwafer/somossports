<script lang="ts" module>
	// One stroke style for every icon in the app (24px grid, 1.8 stroke, square-ish caps).
	const paths = {
		schedule: 'M4 7h16M4 7v12h16V7M4 7V5h16v2M8 3v4M16 3v4M8 12h3M8 16h3M13 12h3',
		chat: 'M4 5h16v11H9l-5 4z',
		teams: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.8.9 3 2.9 3 5.6',
		family: 'M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5',
		sync: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
		club: 'M4 20V8l8-4 8 4v12M4 20h16M9 20v-5h6v5M8 10h.01M12 10h.01M16 10h.01',
		bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
		settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
		out: 'M14 4h6v16h-6M10 8l-4 4 4 4M6 12h10',
		car: 'M3 16v-4l2.5-5h13l2.5 5v4zM3 16v2h3v-2M18 16v2h3v-2M7 12.5h.01M17 12.5h.01M5 12h14',
		note: 'M5 3h10l4 4v14H5zM14 3v5h5M8 13h8M8 17h5',
		alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
		plus: 'M12 5v14M5 12h14',
		check: 'M4 12.5l5 5L20 6.5',
		x: 'M6 6l12 12M18 6L6 18',
		storm: 'M7 15a5 5 0 1 1 1.5-9.8A6 6 0 0 1 19 9a4 4 0 0 1-1 7.9M12 13l-2 4h4l-2 4',
		pin: 'M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
		clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
		megaphone: 'M3 10v4h4l9 5V5L7 10zM19 9a4 4 0 0 1 0 6',
		hash: 'M5 9h15M4 15h15M10 3L8 21M16 3l-2 18',
		shield: 'M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z',
		edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
		bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
		phone: 'M7 2h10v20H7zM11 18h2',
		arrow: 'M5 12h14M13 6l6 6-6 6',
		back: 'M19 12H5M11 6l-6 6 6 6',
		whistle: 'M3 10a5 5 0 0 0 9.6 2H21V8h-9.6A5 5 0 0 0 3 10zM8 10h.01M15 5v3'
	} as const;
	export type IconName = keyof typeof paths;
	export { paths as iconPaths };
</script>

<script lang="ts">
	let { name, size = 18, label }: { name: IconName; size?: number; label?: string } = $props();
</script>

<svg
	class="icon"
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="1.8"
	stroke-linecap="round"
	stroke-linejoin="round"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
><path d={paths[name]} /></svg>

<style>
	.icon { flex: none; display: inline-block; vertical-align: -0.2em; }
</style>
