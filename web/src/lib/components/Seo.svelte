<script lang="ts">
	// Title, description, canonical and language addresses, link previews and
	// structured data for a public page. Signed-in app pages only set a <title>.
	import { page } from '$app/state';
	import { isLocale, type Locale } from '#lib/i18n/core.ts';
	import { SITE_NAME, OG_IMAGE, OG_LOCALE, HREFLANG, SEO_LOCALES, localizedUrl, jsonLd, clip } from '#lib/seo.ts';

	let {
		title,
		description,
		image = null,
		imageAlt = null,
		type = 'website',
		noindex = false,
		data = []
	}: {
		title: string;
		description: string;
		/** An absolute image address for link previews; the brand card when not given. */
		image?: { url: string; width?: number | null; height?: number | null } | null;
		imageAlt?: string | null;
		type?: 'website' | 'article' | 'profile';
		noindex?: boolean;
		/** schema.org objects, each written as its own JSON-LD block. */
		data?: object[];
	} = $props();

	const path = $derived(page.url.pathname);
	const asked = $derived(page.url.searchParams.get('lang'));
	const explicit = $derived<Locale | null>(isLocale(asked) ? asked : null);
	const locale = $derived<Locale>(isLocale(page.data.locale) ? page.data.locale : 'en');
	// Each language address names itself as canonical; the plain address is the default.
	const canonical = $derived(localizedUrl(path, explicit));
	const desc = $derived(clip(description));
	const img = $derived(image ?? OG_IMAGE);
	const alt = $derived(imageAlt ?? (image ? title : OG_IMAGE.alt));
	const blocks = $derived(data.map((d) => jsonLd({ '@context': 'https://schema.org', ...d })).join(''));
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={desc} />
	{#if noindex}
		<meta name="robots" content="noindex, follow" />
	{:else}
		<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
		<link rel="canonical" href={canonical} />
		{#each SEO_LOCALES as l (l)}<link rel="alternate" hreflang={HREFLANG[l]} href={localizedUrl(path, l)} />{/each}
		<link rel="alternate" hreflang="x-default" href={localizedUrl(path, null)} />
	{/if}

	<meta property="og:site_name" content={SITE_NAME} />
	<meta property="og:type" content={type} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={desc} />
	<meta property="og:url" content={canonical} />
	<meta property="og:locale" content={OG_LOCALE[locale]} />
	{#each SEO_LOCALES.filter((l) => l !== locale) as l (l)}<meta property="og:locale:alternate" content={OG_LOCALE[l]} />{/each}
	<meta property="og:image" content={img.url} />
	{#if img.url.startsWith('https:')}<meta property="og:image:secure_url" content={img.url} />{/if}
	{#if img.width}<meta property="og:image:width" content={String(img.width)} />{/if}
	{#if img.height}<meta property="og:image:height" content={String(img.height)} />{/if}
	<meta property="og:image:alt" content={alt} />

	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={desc} />
	<meta name="twitter:image" content={img.url} />
	<meta name="twitter:image:alt" content={alt} />

	{#if blocks}{@html blocks}{/if}
</svelte:head>
