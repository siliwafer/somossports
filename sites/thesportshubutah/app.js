(() => {
	const S = window.SITE;
	// ?somos=<address>&slug=<slug> points the page at another SomosSports server (staging, local).
	const qs = new URLSearchParams(location.search);
	if (/^https?:\/\/[^\s"'<>]+$/.test(qs.get('somos') || '')) S.somosBase = qs.get('somos');
	if (/^[a-z0-9-]+$/.test(qs.get('slug') || '')) S.orgSlug = qs.get('slug');
	const base = S.somosBase.replace(/\/$/, '');
	const link = (kind, code = '') =>
		base + S.links[kind].replace('{slug}', encodeURIComponent(S.orgSlug)).replace('{code}', encodeURIComponent(code));
	const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

	// SomosSports buttons
	document.querySelectorAll('[data-somos]').forEach((a) => {
		a.href = link(a.dataset.somos);
		if (!a.target) { a.target = '_blank'; a.rel = 'noopener'; }
	});

	document.getElementById('join-code').addEventListener('submit', (e) => {
		e.preventDefault();
		const input = e.target.code;
		const code = input.value.trim().replace(/\s+/g, '').toUpperCase();
		if (!code) { input.focus(); return; }
		window.open(link('join', code), '_blank', 'noopener');
	});

	// Images
	const gphoto = (i, w) => `${S.googlePhotos[i]}=w${w}-k-no`;
	const stock = (k, w) => `${S.stock[k]}?auto=format&fit=crop&w=${w}&q=70`;
	document.querySelectorAll('[data-gphoto]').forEach((img) => {
		const i = +img.dataset.gphoto;
		img.src = gphoto(i, 1400);
		img.srcset = `${gphoto(i, 800)} 800w, ${gphoto(i, 1400)} 1400w, ${gphoto(i, 2000)} 2000w`;
		img.sizes = img.classList.contains('hero-img') ? '100vw' : '(max-width: 760px) 100vw, 40vw';
	});
	document.querySelectorAll('[data-stock]').forEach((img) => {
		const k = img.dataset.stock;
		img.src = stock(k, 1400);
		img.srcset = `${stock(k, 800)} 800w, ${stock(k, 1400)} 1400w, ${stock(k, 2000)} 2000w`;
		img.sizes = img.classList.contains('band-img') ? '100vw' : '(max-width: 760px) 100vw, 50vw';
	});

	const gallery = document.getElementById('gallery');
	const alts = ['The futsal court and turf field', 'Court with flags overhead', 'Futsal court and scoreboard', 'A team with the Sports Hub logo', 'Referees at the Hub', 'Youth players on the court', 'The turf field', 'Game night', 'Players on the court', 'The facility'];
	gallery.innerHTML = S.googlePhotos.map((_, i) =>
		`<a class="g-item${i === 0 || i === 3 ? ' wide' : ''}" href="${gphoto(i, 2400)}" target="_blank" rel="noopener"><img src="${gphoto(i, 900)}" alt="${esc(alts[i] || 'The Sports Hub')}" loading="lazy" referrerpolicy="no-referrer"></a>`
	).join('');
	gallery.querySelectorAll('img').forEach((img) => img.addEventListener('error', () => img.closest('a').remove()));
	document.querySelectorAll('img[data-gphoto]').forEach((img) => img.referrerPolicy = 'no-referrer');

	// Nav
	const toggle = document.querySelector('.nav-toggle');
	const links = document.getElementById('nav-links');
	toggle.addEventListener('click', () => {
		const open = links.classList.toggle('open');
		toggle.setAttribute('aria-expanded', open);
	});
	links.addEventListener('click', (e) => { if (e.target.tagName === 'A') { links.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); } });
	const nav = document.querySelector('.nav');
	const onScroll = () => nav.classList.toggle('scrolled', scrollY > 40);
	addEventListener('scroll', onScroll, { passive: true });
	onScroll();
	document.getElementById('year').textContent = new Date().getFullYear();

	// Schedule from SomosSports
	const box = document.getElementById('schedule-app');
	const demo = new URLSearchParams(location.search).has('demo');
	const dayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

	function fallback() {
		box.innerHTML = `
			<div class="sched-empty">
				<strong>Schedules live on SomosSports.</strong>
				<p>See game times, brackets and standings for every league, or get them on your phone with the app.</p>
				<div class="cta-row">
					<a class="btn btn-dark" href="${link('schedule')}" target="_blank" rel="noopener">View schedules ↗</a>
					<a class="btn btn-outline" href="${link('register')}" target="_blank" rel="noopener">Register a team</a>
				</div>
			</div>`;
	}

	function gameRow(g) {
		const d = g.startsAt ? new Date(g.startsAt) : null;
		const when = d ? `<span class="g-day">${dayFmt.format(d)}</span><span class="g-time">${timeFmt.format(d)}</span>` : `<span class="g-day">Round ${g.round}</span><span class="g-time">TBA</span>`;
		const final = g.status === 'final' && g.homeScore !== null;
		const score = final ? `<span class="g-score">${g.homeScore}–${g.awayScore}</span>` : g.status === 'cancelled' ? '<span class="g-score muted">Cancelled</span>' : '<span class="g-vs">vs</span>';
		const win = (a, b) => final && a > b ? ' win' : '';
		return `<li class="game${final ? ' done' : ''}">
			<div class="g-when">${when}</div>
			<div class="g-teams"><span class="t${win(g.homeScore, g.awayScore)}">${esc(g.home || 'TBD')}</span>${score}<span class="t${win(g.awayScore, g.homeScore)}">${esc(g.away || 'TBD')}</span></div>
			${g.locationName ? `<div class="g-where">${esc(g.locationName)}</div>` : ''}
		</li>`;
	}

	function divisionHtml(d) {
		const now = Date.now();
		const upcoming = d.games.filter((g) => g.status === 'scheduled' && (!g.startsAt || new Date(g.startsAt).getTime() > now - 3 * 3600e3)).slice(0, 6);
		const results = d.games.filter((g) => g.status === 'final').slice(-4).reverse();
		const games = upcoming.length || results.length
			? `${upcoming.length ? `<h4>Upcoming</h4><ul class="games">${upcoming.map(gameRow).join('')}</ul>` : ''}
			   ${results.length ? `<h4>Recent results</h4><ul class="games">${results.map(gameRow).join('')}</ul>` : ''}`
			: `<p class="muted">${d.teams.length ? `${d.teams.length} teams signed up. Schedule coming soon.` : 'Teams are signing up now.'}</p>`;
		const table = d.standings && d.standings.length
			? `<div class="standings"><h4>Standings</h4><table>
				<thead><tr><th>Team</th><th>W</th><th>L</th><th>T</th><th>GD</th><th>Pts</th></tr></thead>
				<tbody>${d.standings.map((s, i) => `<tr><td><span class="pos">${i + 1}</span>${esc(s.teamName)}</td><td>${s.w}</td><td>${s.l}</td><td>${s.t}</td><td>${s.diff > 0 ? '+' : ''}${s.diff}</td><td><strong>${s.pts}</strong></td></tr>`).join('')}</tbody>
			</table></div>`
			: '';
		return `<div class="div-body${table ? ' has-table' : ''}"><div>${games}</div>${table}</div>`;
	}

	function render(org) {
		const tabs = [];
		for (const l of org.leagues) for (const d of l.divisions) tabs.push({ l, d });
		if (!tabs.length) return fallback();
		let active = 0;
		const draw = () => {
			const { l, d } = tabs[active];
			box.innerHTML = `
				${demo ? '<p class="demo-note">Sample data. Remove <code>?demo</code> from the address to load the live schedule.</p>' : ''}
				<div class="tabs" role="tablist">${tabs.map((t, i) => `<button role="tab" aria-selected="${i === active}" data-i="${i}">${esc(t.l.name)}<small>${esc(t.d.name)}</small></button>`).join('')}</div>
				<div class="div-card">
					<div class="div-head">
						<div><h3>${esc(l.name)} · ${esc(d.name)}</h3><p class="muted small">${esc(l.season)}${d.teams.length ? ` · ${d.teams.length} teams` : ''}</p></div>
						${l.registrationOpen ? `<a class="btn btn-volt btn-sm" href="${link('register')}" target="_blank" rel="noopener">Registration open · Sign up</a>` : ''}
					</div>
					${divisionHtml(d)}
				</div>`;
			box.querySelectorAll('[role=tab]').forEach((b) => b.addEventListener('click', () => { active = +b.dataset.i; draw(); }));
		};
		draw();
	}

	const url = demo ? 'sample-schedule.json' : `${base}/api/v1/public/orgs/${encodeURIComponent(S.orgSlug)}`;
	fetch(url, { headers: { accept: 'application/json' } })
		.then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
		.then(render)
		.catch(fallback);
})();
