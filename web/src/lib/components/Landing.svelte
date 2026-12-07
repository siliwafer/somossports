<script lang="ts">
	// The public home page at somossports.com for visitors who aren't signed in.
	// Screenshots live in /static/landing (captured from the seeded demo data).
	import { tr } from '#lib/i18n/index.svelte.ts';
	import Logo from './Logo.svelte';
	import Icon, { type IconName } from './Icon.svelte';
	import { page } from '$app/state';
	import Seo from './Seo.svelte';
	import { LOCALES } from '#lib/i18n/core.ts';
	import { SITE, SITE_NAME, LOGO, HREFLANG } from '#lib/seo.ts';

	// While production sign-ups are switched off, the calls to action point at sign-in instead.
	const open = $derived(page.data.signupsOpen !== false);

	// Set these once the apps are live in the stores; until then the page says "coming soon".
	const APP_STORE_URL: string | null = null;
	const PLAY_STORE_URL: string | null = null;

	const pile = [
		'A scheduling app',
		'A group text',
		'A carpool spreadsheet',
		'A scorekeeping app',
		'A streaming app',
		'A registration site',
		'A ticketing site',
		'A paper waiver'
	];

	const gains: { icon: IconName; title: string; body: string }[] = [
		{ icon: 'family', title: 'Built around the family, not the team', body: 'Three kids, five teams, two sports: one calendar, colour-coded by kid, with clashes flagged before they bite.' },
		{ icon: 'shieldcheck', title: 'Safe for kids by design', body: 'No private messages between adults and minors: guardians are copied automatically. Under-13 logins need a parent’s consent.' },
		{ icon: 'sync', title: 'A calendar that really syncs', body: 'Games land in Apple, Google or Outlook calendars, and Instant sync writes changes to your phone in seconds.' },
		{ icon: 'live', title: 'Live scores and game video', body: 'Keep score from the sideline, go live, and share moments and clips with the families who couldn’t make it.' },
		{ icon: 'trophy', title: 'Run the whole league', body: 'Divisions, registration, fees, forms, refs and a public league page, all from the same app families already use.' },
		{ icon: 'ticket', title: 'Sell tickets and parking', body: 'Venues with seating charts, ticket sales and QR check-in at the gate.' },
		{ icon: 'upload', title: 'Bring your data', body: 'Import teams, rosters and families from the spreadsheets and exports you already have.' },
		{ icon: 'hash', title: 'English, Español, 中文', body: 'The whole app, on every platform, in three languages, so no family gets left out of the group chat.' }
	];

	const people: { icon: IconName; who: string; what: string }[] = [
		{ icon: 'parents', who: 'Parents & guardians', what: 'Every player’s schedule, RSVPs, rides and payments in one place.' },
		{ icon: 'me', who: 'Players', what: 'Your games, your team chat, your profile for recruiters.' },
		{ icon: 'whistle', who: 'Coaches', what: 'Rosters, attendance, subs, live scoring and announcements.' },
		{ icon: 'club', who: 'Clubs', what: 'Every team, coach and game at a glance, with club staff roles.' },
		{ icon: 'trophy', who: 'Leagues & rec departments', what: 'Divisions, registration, fees, standings and a public league page.' },
		{ icon: 'flag', who: 'Refs', what: 'Assignments and confirmations, right next to the game.' },
		{ icon: 'search', who: 'Scouts & recruiters', what: 'Expos, rosters and player profiles shared with permission.' },
		{ icon: 'ticket', who: 'Venues & fans', what: 'Tickets, seating, parking and check-in for game day.' }
	];

	const faq: { q: string; a: string }[] = [
		{ q: 'What is Somos Sports?', a: 'Somos Sports is one app for everyone in youth and amateur sports: family schedules, team chat, live scores and game video, leagues and registration, payments and tickets, on iPhone, Android and the web.' },
		{ q: 'Is Somos Sports free?', a: 'Creating an account is free for parents, players, coaches and refs. When a team or league collects fees or sells tickets, the payer sees one total with fees included.' },
		{ q: 'Is the team chat safe for kids?', a: 'Adults can’t message a minor privately: a guardian is always copied. Team chat is for players 13 and up, and players under 13 need a parent’s verified consent before they get a login.' },
		{ q: 'Does it sync with Google Calendar, Apple Calendar and Outlook?', a: 'Yes. Subscribe once and every game, time change and cancellation shows up on its own, one calendar per kid, per team or for the whole family.' },
		{ q: 'Can I run a whole league or rec department with it?', a: 'Yes. Set up divisions, brackets and round-robins, take registration, collect fees and forms, assign refs, and publish a public league page with schedules and standings.' },
		{ q: 'Does Somos Sports work in Spanish and Chinese?', a: 'Yes. The whole app, on every platform, is in English, Español and 中文, and each person sees it in their own language.' },
		{ q: 'Can I bring my rosters from another app?', a: 'Yes. Import teams, rosters and families from the spreadsheets and exports you already have.' }
	];

	// What search engines read about the product (JSON-LD).
	const structured = $derived([
		{
			'@type': 'Organization',
			'@id': `${SITE}/#organization`,
			name: SITE_NAME,
			url: `${SITE}/`,
			logo: { '@type': 'ImageObject', url: LOGO, width: 512, height: 512 },
			slogan: tr('Every player. Every game. One app.')
		},
		{
			'@type': 'WebSite',
			'@id': `${SITE}/#website`,
			name: SITE_NAME,
			alternateName: ['Somos', 'SomosSports'],
			url: `${SITE}/`,
			inLanguage: LOCALES.map((l) => HREFLANG[l.id]),
			publisher: { '@id': `${SITE}/#organization` }
		},
		{
			'@type': 'SoftwareApplication',
			'@id': `${SITE}/#app`,
			name: SITE_NAME,
			url: `${SITE}/`,
			applicationCategory: 'SportsApplication',
			applicationSubCategory: tr('Youth sports team management'),
			operatingSystem: 'iOS, Android, Web',
			description: tr('One youth sports app for schedules, team chat, live scores, leagues, payments and tickets. Free for families, coaches and clubs on iPhone, Android and the web.'),
			inLanguage: LOCALES.map((l) => HREFLANG[l.id]),
			offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
			featureList: gains.map((g) => tr(g.title)),
			audience: people.map((p) => ({ '@type': 'Audience', audienceType: tr(p.who) })),
			screenshot: ['web-schedule', 'web-live', 'web-org', 'ios-today', 'android-chat'].map((n) => `${SITE}/landing/${n}.webp`),
			publisher: { '@id': `${SITE}/#organization` }
		},
		{
			'@type': 'FAQPage',
			mainEntity: faq.map((f) => ({ '@type': 'Question', name: tr(f.q), acceptedAnswer: { '@type': 'Answer', text: tr(f.a) } }))
		}
	]);
</script>

<Seo
	title={tr("Somos Sports · Youth sports app for families, teams and leagues")}
	description={tr("One youth sports app for schedules, team chat, live scores, leagues, payments and tickets. Free for families, coaches and clubs on iPhone, Android and the web.")}
	data={structured}
/>
<svelte:head>
	<!-- The hero headline and body text: fetch the fonts with the page, not after the CSS. -->
	<link rel="preload" href="/fonts/BarlowCondensed-ExtraBoldItalic.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
	<link rel="preload" href="/fonts/Barlow-Regular.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<div class="landing">
	<header class="top">
		<div class="wrap bar">
			<a class="brand" href="/" aria-label="Somos Sports"><Logo size={34} /></a>
			<nav class="links">
				<a href="#features">{tr("Features")}</a>
				<a href="#everyone">{tr("Who it's for")}</a>
				<a href="#faq">{tr("FAQ")}</a>
				{#if open}<a href="/login">{tr("Sign in")}</a>
				<a class="btn-cta small" href="/signup">{tr("Get started")}</a>
				{:else}<a class="btn-cta small" href="/login">{tr("Sign in")}</a>{/if}
			</nav>
		</div>
	</header>

	<section class="hero">
		<div class="wrap hero-grid">
			<div class="hero-copy">
				<p class="kicker">{tr("For everyone in the game")}</p>
				<h1>{tr("Every player.")}<br />{tr("Every game.")}<br /><em>{tr("One app.")}</em></h1>
				<p class="lede">{tr("Schedules, team chat, live scores, leagues, payments and tickets for families, players, coaches, refs, clubs and leagues. Stop juggling apps and start playing.")}</p>
				<div class="ctas">
					{#if open}<a class="btn-cta" href="/signup">{tr("Create your free account")}</a>
					<a class="btn-ghost" href="/join">{tr("I have an invite code")}</a>
					{:else}<a class="btn-cta" href="/login">{tr("Sign in")}</a>
					<span class="soon-note">{tr("New accounts open soon.")}</span>{/if}
				</div>
				<p class="platforms"><Icon name="check" size={16} /> {tr("iPhone, Android and the web")} <span aria-hidden="true">·</span> {tr("English, Español, 中文")}</p>
			</div>
			<div class="hero-art" aria-hidden="true">
				<div class="browser">
					<div class="chrome"><span></span><span></span><span></span></div>
					<img src="/landing/web-schedule.webp" alt="" width="1600" height="1000" loading="eager" fetchpriority="high" />
				</div>
				<div class="phone p1"><img src="/landing/ios-today.webp" alt="" width="640" height="1391" loading="eager" /></div>
				<div class="phone p2"><img src="/landing/android-schedule.webp" alt="" width="640" height="1422" loading="eager" /></div>
			</div>
		</div>
	</section>

	<section class="pile">
		<div class="wrap">
			<h2 class="section-h">{tr("Replace the pile")}</h2>
			<p class="section-sub">{tr("Most teams run on a stack of apps that don't talk to each other. Somos Sports does all of it, in one place, with one login.")}</p>
			<ul class="pile-list">
				{#each pile as p (p)}<li><s>{tr(p)}</s></li>{/each}
				<li class="win"><Logo size={26} /></li>
			</ul>
		</div>
	</section>

	<section id="features" class="feature">
		<div class="wrap split">
			<div class="copy">
				<p class="kicker">{tr("The family calendar")}</p>
				<h2>{tr("Every player, every team, one schedule")}</h2>
				<p>{tr("See the whole family's week at a glance, colour-coded by kid. Overlaps are flagged, RSVPs take one tap per kid, and you can see who's driving and how many seats are left.")}</p>
				<ul class="ticks">
					<li>{tr("Filter by kid, team, home, away or travel")}</li>
					<li>{tr("Spot games more than three hours from home")}</li>
					<li>{tr("Co-parents and grandparents get their own login")}</li>
				</ul>
			</div>
			<div class="art duo">
				<div class="browser"><div class="chrome"><span></span><span></span><span></span></div><img src="/landing/web-schedule.webp" alt={tr("The family schedule on the web")} width="1600" height="1000" loading="lazy" decoding="async" /></div>
				<div class="phone"><img src="/landing/ios-schedule.webp" alt={tr("The family schedule on iPhone")} width="640" height="1391" loading="lazy" decoding="async" /></div>
			</div>
		</div>
	</section>

	<section class="feature dark">
		<div class="wrap split rev">
			<div class="copy">
				<p class="kicker">{tr("Game day")}</p>
				<h2>{tr("Live scores, live video")}</h2>
				<p>{tr("Coaches keep score from the sideline: goals, assists and cards, player by player. Families follow along live, and grandparents who couldn't make it watch the stream or the clips afterwards.")}</p>
				<ul class="ticks">
					<li>{tr("Score by period, with who scored")}</li>
					<li>{tr("Go live, record, and clip the best moments")}</li>
					<li>{tr("Refs assigned and confirmed on the game")}</li>
				</ul>
			</div>
			<div class="art duo">
				<div class="browser"><div class="chrome"><span></span><span></span><span></span></div><img src="/landing/web-live.webp" alt={tr("Live scoring a game")} width="1600" height="1000" loading="lazy" decoding="async" /></div>
				<div class="phone"><img src="/landing/android-today.webp" alt={tr("A live game on Android")} width="640" height="1422" loading="lazy" decoding="async" /></div>
			</div>
		</div>
	</section>

	<section class="feature">
		<div class="wrap split">
			<div class="copy">
				<p class="kicker">{tr("Team chat")}</p>
				<h2>{tr("Chat that's safe for kids")}</h2>
				<p>{tr("Announcements only coaches post in, a team chat for players 13 and up, a parents-only room and direct messages. Adults can't message a minor privately: a guardian is always copied.")}</p>
				<ul class="ticks">
					<li>{tr("Photos, documents and read-only announcements")}</li>
					<li>{tr("Works offline and catches up when you're back")}</li>
					<li>{tr("Report a message in one tap")}</li>
				</ul>
			</div>
			<div class="art phones">
				<div class="phone"><img src="/landing/ios-chat.webp" alt={tr("Team chat on iPhone")} width="640" height="1391" loading="lazy" decoding="async" /></div>
				<div class="phone"><img src="/landing/android-chat.webp" alt={tr("Team chat on Android")} width="640" height="1422" loading="lazy" decoding="async" /></div>
			</div>
		</div>
	</section>

	<section class="feature tint">
		<div class="wrap split rev">
			<div class="copy">
				<p class="kicker">{tr("Calendar sync")}</p>
				<h2>{tr("In your calendar, not another app")}</h2>
				<p>{tr("Subscribe once in Apple Calendar, Google or Outlook. New games, time changes and cancellations show up on their own, titled the way you'd write them: \"Mia – Soccer vs. Eagles (Away)\".")}</p>
				<ul class="ticks">
					<li>{tr("One calendar per kid, per team, or the whole family")}</li>
					<li>{tr("Instant sync on iPhone and Android")}</li>
					<li>{tr("Arrival times, addresses and reminders included")}</li>
				</ul>
			</div>
			<div class="art">
				<div class="browser"><div class="chrome"><span></span><span></span><span></span></div><img src="/landing/web-calendar.webp" alt={tr("Calendar sync settings")} width="1600" height="1000" loading="lazy" decoding="async" /></div>
			</div>
		</div>
	</section>

	<section class="feature">
		<div class="wrap split">
			<div class="copy">
				<p class="kicker">{tr("For organizers")}</p>
				<h2>{tr("Run a league, a club or a venue")}</h2>
				<p>{tr("Set up divisions and registration, collect fees and forms, assign refs and publish a public league page. Add your venues with seating charts and sell tickets and parking with QR check-in.")}</p>
				<ul class="ticks">
					<li>{tr("Import teams and families from spreadsheets")}</li>
					<li>{tr("Payers see one total, fees included")}</li>
					<li>{tr("Switch between your own view and organizer mode")}</li>
				</ul>
			</div>
			<div class="art">
				<div class="browser"><div class="chrome"><span></span><span></span><span></span></div><img src="/landing/web-org.webp" alt={tr("An organization with leagues, venues and ticket sales")} width="1600" height="1000" loading="lazy" decoding="async" /></div>
			</div>
		</div>
	</section>

	<section class="gains">
		<div class="wrap">
			<h2 class="section-h">{tr("Why teams switch")}</h2>
			<div class="gain-grid">
				{#each gains as g (g.title)}
					<div class="gain">
						<span class="gi"><Icon name={g.icon} size={22} /></span>
						<h3>{tr(g.title)}</h3>
						<p>{tr(g.body)}</p>
					</div>
				{/each}
			</div>
		</div>
	</section>

	<section id="everyone" class="everyone">
		<div class="wrap">
			<p class="kicker">{tr("Somos means \"we are\"")}</p>
			<h2 class="section-h">{tr("Everyone in sports belongs here")}</h2>
			<p class="section-sub">{tr("One account works for every role you play. Coach one team, parent on another, ref on Saturdays: it's all in the same app.")}</p>
			<div class="people">
				{#each people as p (p.who)}
					<div class="person">
						<Icon name={p.icon} size={24} />
						<div>
							<h3>{tr(p.who)}</h3>
							<p>{tr(p.what)}</p>
						</div>
					</div>
				{/each}
			</div>
		</div>
	</section>

	<section class="apps">
		<div class="wrap apps-grid">
			<div class="copy">
				<h2>{tr("On every phone. And the web.")}</h2>
				<p>{tr("Native apps for iPhone and Android, and the full app in any browser. Your family, your teams and your messages follow you everywhere.")}</p>
				<div class="stores">
					{#if APP_STORE_URL}<a class="store" href={APP_STORE_URL}><strong>{tr("App Store")}</strong><span>{tr("Download for iPhone")}</span></a>
					{:else}<span class="store soon"><strong>{tr("App Store")}</strong><span>{tr("Coming soon")}</span></span>{/if}
					{#if PLAY_STORE_URL}<a class="store" href={PLAY_STORE_URL}><strong>{tr("Google Play")}</strong><span>{tr("Download for Android")}</span></a>
					{:else}<span class="store soon"><strong>{tr("Google Play")}</strong><span>{tr("Coming soon")}</span></span>{/if}
					{#if open}<a class="store" href="/signup"><strong>{tr("Web app")}</strong><span>{tr("Start now in your browser")}</span></a>
					{:else}<span class="store soon"><strong>{tr("Web app")}</strong><span>{tr("Coming soon")}</span></span>{/if}
				</div>
			</div>
			<div class="art trio" aria-hidden="true">
				<div class="phone"><img src="/landing/android-chat.webp" alt="" width="640" height="1422" loading="lazy" decoding="async" /></div>
				<div class="phone"><img src="/landing/ios-today.webp" alt="" width="640" height="1391" loading="lazy" decoding="async" /></div>
				<div class="phone"><img src="/landing/android-today.webp" alt="" width="640" height="1422" loading="lazy" decoding="async" /></div>
			</div>
		</div>
	</section>

	<section id="faq" class="faq">
		<div class="wrap">
			<h2 class="section-h">{tr("Questions, answered")}</h2>
			<div class="faq-list">
				{#each faq as f (f.q)}
					<details>
						<summary><h3>{tr(f.q)}</h3></summary>
						<p>{tr(f.a)}</p>
					</details>
				{/each}
			</div>
		</div>
	</section>

	<section class="final">
		<div class="wrap">
			<h2>{tr("Your season starts here.")}</h2>
			<p>{tr("Create an account in a minute, then add your kids, join a team with the coach's code, or set up your own.")}</p>
			<div class="ctas center">
				{#if open}<a class="btn-cta" href="/signup">{tr("Create your free account")}</a>
				<a class="btn-ghost" href="/login">{tr("Sign in")}</a>
				{:else}<a class="btn-cta" href="/login">{tr("Sign in")}</a>
				<span class="soon-note">{tr("New accounts open soon.")}</span>{/if}
			</div>
		</div>
	</section>

	<footer class="foot">
		<div class="wrap foot-row">
			<Logo size={26} />
			<nav>
				<a href="/login">{tr("Sign in")}</a>
				{#if open}<a href="/signup">{tr("Create an account")}</a>{/if}
				<a href="/privacy">{tr("Privacy")}</a>
				<a href="/terms">{tr("Terms")}</a>
			</nav>
			<nav class="langs" aria-label={tr("Language")}>
				{#each LOCALES as l (l.id)}<a href="/?lang={l.id}" hreflang={HREFLANG[l.id]} lang={HREFLANG[l.id]} data-sveltekit-reload>{l.label}</a>{/each}
			</nav>
			<span class="faint">© {new Date().getFullYear()} Somos Sports</span>
		</div>
	</footer>
</div>

<style>
	.landing { --mid: #0a0d15; --mid-2: #141a28; --blue: #2745ef; --blue-hi: #8ea0ff; background: var(--bg); color: var(--text); overflow-x: clip; }
	.wrap { max-width: 1200px; margin: 0 auto; padding: 0 24px; }
	h1, h2, h3 { font-family: var(--display); text-transform: uppercase; margin: 0; }
	.kicker { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .14em; color: var(--brand-text); font-size: .95rem; margin: 0 0 10px; }
	a:hover { text-decoration: none; }

	/* Top bar */
	.top { position: sticky; top: 0; z-index: 10; background: color-mix(in srgb, var(--mid) 92%, transparent); backdrop-filter: blur(10px); color: #fff; }
	.bar { display: flex; align-items: center; justify-content: space-between; height: 64px; gap: 16px; }
	.brand { color: #fff; display: inline-flex; }
	.links { display: flex; align-items: center; gap: 22px; }
	.links a { color: #c9cfdc; font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .95rem; }
	.links a:hover { color: #fff; }
	.links a.btn-cta { color: #fff; }

	.btn-cta, .btn-ghost { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border-radius: 999px; padding: 14px 26px; font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: 1.05rem; transition: transform .12s ease, background .12s ease; }
	.btn-cta { background: var(--blue); color: #fff; }
	.btn-cta:hover { background: #1c37d6; transform: translateY(-1px); }
	.btn-cta.small { padding: 8px 16px; font-size: .9rem; }
	.btn-ghost { border: 1.5px solid currentColor; color: inherit; }
	.btn-ghost:hover { transform: translateY(-1px); }

	/* Hero */
	.hero { position: relative; background: var(--mid); color: #fff; padding: 72px 0 96px; isolation: isolate; }
	.hero::after { content: ''; position: absolute; z-index: -1; inset: 0 0 0 35%; background: repeating-linear-gradient(115deg, transparent 0 34px, var(--mid-2) 34px 64px); -webkit-mask-image: linear-gradient(to right, transparent, #000 45%); mask-image: linear-gradient(to right, transparent, #000 45%); }
	.hero-grid { display: grid; grid-template-columns: 1fr 1.1fr; gap: 48px; align-items: center; }
	.hero .kicker { color: var(--blue-hi); }
	.hero h1 { font-weight: 800; font-style: italic; font-size: clamp(3.2rem, 7vw, 6rem); line-height: .88; letter-spacing: -.005em; }
	.hero h1 em { color: var(--blue-hi); font-style: italic; }
	.lede { font-size: 1.2rem; line-height: 1.5; color: #c9cfdc; margin: 24px 0 30px; max-width: 36ch; }
	.ctas { display: flex; flex-wrap: wrap; gap: 12px; }
	.ctas.center { justify-content: center; }
	.soon-note { align-self: center; font-weight: 600; opacity: .8; }
	.platforms { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: #9aa3b6; font-size: .95rem; margin: 22px 0 0; }

	.hero-art { position: relative; min-height: 460px; }
	.hero-art .browser { position: absolute; top: 0; right: 0; width: 92%; }
	.hero-art .phone { position: absolute; width: 30%; }
	.hero-art .p1 { left: 0; bottom: -40px; transform: rotate(-4deg); }
	.hero-art .p2 { right: -2%; bottom: -70px; transform: rotate(5deg); }

	/* Device frames */
	.browser { border-radius: 14px; overflow: hidden; background: #fff; box-shadow: 0 30px 70px -20px rgba(4, 8, 20, .55), 0 0 0 1px rgba(10, 13, 21, .08); }
	.chrome { display: flex; gap: 6px; padding: 10px 12px; background: #e8ebf1; }
	.chrome span { width: 10px; height: 10px; border-radius: 50%; background: #c3c8d3; }
	.browser img { display: block; width: 100%; height: auto; }
	.phone { border-radius: 34px; padding: 7px; background: var(--mid); box-shadow: 0 30px 60px -18px rgba(4, 8, 20, .6), 0 0 0 1px rgba(255, 255, 255, .08) inset; }
	.phone img { display: block; width: 100%; height: auto; border-radius: 27px; }

	/* The pile */
	.pile { padding: 88px 0 64px; text-align: center; }
	.section-h { font-weight: 800; font-style: italic; font-size: clamp(2.2rem, 4.5vw, 3.4rem); line-height: .95; }
	.section-sub { color: var(--muted); font-size: 1.15rem; line-height: 1.5; max-width: 60ch; margin: 16px auto 0; }
	.pile-list { list-style: none; padding: 0; margin: 36px auto 0; display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; max-width: 900px; }
	.pile-list li { padding: 10px 16px; border-radius: 999px; background: var(--surface); color: var(--muted); font-weight: 600; }
	.pile-list s { text-decoration-thickness: 2px; text-decoration-color: var(--danger); }
	.pile-list .win { background: var(--mid); color: #fff; padding: 8px 18px; display: inline-flex; align-items: center; }

	/* Feature rows */
	.feature { padding: 72px 0; }
	.feature.dark { background: var(--mid); color: #fff; }
	.feature.dark .kicker { color: var(--blue-hi); }
	.feature.dark p, .feature.dark li { color: #c9cfdc; }
	.feature.tint { background: var(--surface); }
	.split { display: grid; grid-template-columns: 1fr 1.25fr; gap: 56px; align-items: center; }
	.split.rev .copy { order: 2; }
	.copy h2 { font-weight: 800; font-style: italic; font-size: clamp(2rem, 4vw, 3rem); line-height: .95; margin-bottom: 18px; }
	.copy p { font-size: 1.1rem; line-height: 1.55; color: var(--muted); margin: 0 0 18px; }
	.ticks { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
	.ticks li { position: relative; padding-left: 28px; font-weight: 600; color: var(--text); }
	.ticks li::before { content: ''; position: absolute; left: 0; top: .2em; width: 18px; height: 18px; border-radius: 5px; background: var(--blue) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12l5 5L20 7'/%3E%3C/svg%3E") center/12px no-repeat; }

	.art { position: relative; }
	.art.duo { padding: 0 0 60px; }
	.art.duo .phone { position: absolute; width: 30%; right: -12px; bottom: 0; }
	.art.duo .browser { width: 88%; }
	.art.phones { display: flex; justify-content: center; gap: 24px; }
	.art.phones .phone { width: min(46%, 270px); }
	.art.phones .phone:last-child { margin-top: 56px; }

	/* Gains */
	.gains { padding: 88px 0; background: var(--mid); color: #fff; text-align: center; }
	.gain-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-top: 40px; text-align: left; }
	.gain { background: var(--mid-2); border: 1px solid #1f2638; border-radius: var(--radius); padding: 22px; }
	.gi { display: inline-flex; width: 42px; height: 42px; align-items: center; justify-content: center; border-radius: 10px; background: var(--blue); color: #fff; margin-bottom: 14px; }
	.gain h3 { font-size: 1.3rem; font-weight: 700; line-height: 1.05; margin-bottom: 8px; }
	.gain p { color: #aeb6c7; margin: 0; line-height: 1.45; font-size: .98rem; }

	/* Everyone */
	.everyone { padding: 88px 0; text-align: center; }
	.people { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-top: 40px; text-align: left; }
	.person { display: flex; gap: 14px; align-items: flex-start; padding: 20px; border-radius: var(--radius); background: var(--surface); color: var(--brand-text); }
	.person h3 { font-size: 1.2rem; font-weight: 700; color: var(--text); margin-bottom: 4px; }
	.person p { margin: 0; color: var(--muted); line-height: 1.4; font-size: .95rem; }

	/* Apps */
	.apps { padding: 80px 0; background: var(--surface); overflow: hidden; }
	.apps-grid { display: grid; grid-template-columns: 1fr 1.1fr; gap: 48px; align-items: center; }
	.stores { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 6px; }
	.store { display: flex; flex-direction: column; padding: 10px 18px; border-radius: 12px; background: var(--mid); color: #fff; min-width: 160px; }
	.store strong { font-family: var(--display); text-transform: uppercase; letter-spacing: .06em; font-size: 1.1rem; }
	.store span { font-size: .85rem; color: #aeb6c7; }
	.store.soon { background: transparent; color: var(--text); border: 1.5px dashed var(--rule); }
	.store.soon span { color: var(--muted); }
	.art.trio { display: flex; justify-content: center; align-items: center; gap: 18px; }
	.art.trio .phone { width: 31%; }
	.art.trio .phone:nth-child(2) { transform: translateY(-28px); }

	/* Final */
	.final { padding: 96px 0; text-align: center; background: var(--mid); color: #fff; position: relative; isolation: isolate; }
	.final::after { content: ''; position: absolute; z-index: -1; inset: 0; background: repeating-linear-gradient(115deg, transparent 0 34px, var(--mid-2) 34px 64px); -webkit-mask-image: radial-gradient(ellipse at center, transparent 30%, #000 80%); mask-image: radial-gradient(ellipse at center, transparent 30%, #000 80%); }
	.final h2 { font-weight: 800; font-style: italic; font-size: clamp(2.4rem, 5vw, 4rem); line-height: .95; }
	.final p { color: #c9cfdc; font-size: 1.15rem; max-width: 52ch; margin: 18px auto 28px; line-height: 1.5; }

	.foot { padding: 28px 0; border-top: 1px solid var(--border); }
	.foot-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
	.foot nav { display: flex; gap: 20px; flex-wrap: wrap; }
	.foot nav a { color: var(--muted); }
	.foot .langs { gap: 14px; }

	/* FAQ */
	.faq { padding: 88px 0; }
	.faq .section-h { text-align: center; }
	.faq-list { max-width: 820px; margin: 36px auto 0; display: grid; gap: 10px; }
	.faq details { background: var(--surface); border-radius: var(--radius); padding: 0 22px; }
	.faq summary { cursor: pointer; list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 0; }
	.faq summary::-webkit-details-marker { display: none; }
	.faq summary::after { content: '+'; font-family: var(--display); font-weight: 700; font-size: 1.6rem; line-height: 1; color: var(--brand-text); transition: transform .15s ease; }
	.faq details[open] summary::after { transform: rotate(45deg); }
	.faq summary h3 { font-size: 1.25rem; font-weight: 700; line-height: 1.1; }
	.faq details p { margin: 0 0 20px; color: var(--muted); font-size: 1.05rem; line-height: 1.55; }

	@media (max-width: 1000px) {
		.gain-grid, .people { grid-template-columns: repeat(2, 1fr); }
	}
	@media (max-width: 860px) {
		.wrap { padding: 0 16px; }
		.links a:not(.btn-cta) { display: none; }
		.links a[href='/login'] { display: inline; }
		.hero { padding: 48px 0 72px; }
		.hero-grid, .split, .apps-grid { grid-template-columns: 1fr; gap: 36px; }
		.split.rev .copy { order: 0; }
		.hero-art { min-height: 0; padding-bottom: 70px; }
		.hero-art .browser { position: relative; width: 100%; }
		.hero-art .phone { width: 34%; }
		.hero-art .p1 { left: 2%; bottom: 0; }
		.hero-art .p2 { right: 2%; bottom: -10px; }
		.feature, .pile, .gains, .everyone, .apps, .faq { padding: 56px 0; }
		.art.duo .phone { right: 0; width: 34%; }
	}
	@media (max-width: 560px) {
		.gain-grid, .people { grid-template-columns: 1fr; }
		.links { gap: 14px; }
		.btn-cta, .btn-ghost { width: 100%; }
		.links .btn-cta { width: auto; }
	}
</style>
