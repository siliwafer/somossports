(() => {
	const S = window.SITE;
	const base = S.somosBase.replace(/\/$/, '');
	const link = (kind, code = '') => base + S.links[kind].replace('{code}', encodeURIComponent(code));
	const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
	const $ = (sel, el = document) => el.querySelector(sel);
	const app = $('#app');
	const store = {
		get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
		set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
	};

	// Dates: their times are local wall-clock, so parse without a time zone.
	const at = (s) => new Date(s);
	const dayKey = (s) => s.slice(0, 10);
	const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
	const fmtDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
	const fmtShort = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	const fmtTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
	const n = (x) => Number(x || 0).toLocaleString('en-US');

	function wireSomos(root = document) {
		root.querySelectorAll('[data-somos]').forEach((a) => {
			a.href = link(a.dataset.somos);
			a.target = '_blank';
			a.rel = 'noopener';
		});
		root.querySelectorAll('img[data-stock]').forEach((img) => {
			const u = S.stock[img.dataset.stock];
			img.src = `${u}?auto=format&fit=crop&w=900&q=70`;
		});
	}

	// ---------- Data ----------
	let index = null;
	const facCache = {};
	const getIndex = () => index ? Promise.resolve(index) : fetch('data/facilities.json').then((r) => r.json()).then((d) => (index = d));
	const getFacility = (id) => facCache[id] ? Promise.resolve(facCache[id]) : fetch(`data/${id}.json`).then((r) => {
		if (!r.ok) throw new Error('missing');
		return r.json();
	}).then((d) => (facCache[id] = prep(d)));

	function prep(f) {
		// Every game once (a crossover game is listed under both divisions), tagged with its division.
		const seen = new Map();
		for (const d of f.divisions) for (const g of d.games) {
			const k = `${g.at}|${g.field}|${g.home}|${g.away}`;
			if (!seen.has(k)) seen.set(k, { ...g, div: d.name, divId: d.id, cls: d.class });
		}
		f.allGames = [...seen.values()].sort((a, b) => a.at.localeCompare(b.at) || String(a.field).localeCompare(String(b.field), 'en', { numeric: true }));
		f.teamNames = [...new Set(f.divisions.flatMap((d) => d.teams.map((t) => t.name)))].filter(Boolean).sort();
		return f;
	}

	const CLASS_ORDER = ['COED', 'MEN', 'WOMEN', 'YOUTH'];
	const classLabel = (c) => ({ COED: 'Coed', MEN: "Men's", WOMEN: "Women's", YOUTH: 'Youth' })[c] || (c ? c[0] + c.slice(1).toLowerCase() : 'Other');
	const facTitle = (f) => `${f.city}, ${f.state}`;

	// ---------- Router ----------
	function route() {
		const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
		document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', !parts[0] && a.dataset.nav === 'home'));
		if (parts[0] === 'f' && parts[1]) return facilityView(+parts[1], parts[2] || 'schedule', parts[3]);
		homeView();
	}
	addEventListener('hashchange', route);

	// ---------- Home ----------
	function homeView() {
		document.title = "Let's Play Soccer · Indoor Soccer Leagues for Adults & Youth";
		app.innerHTML = '';
		app.append($('#tpl-home').content.cloneNode(true));
		wireSomos(app);
		$('#fac-switch').hidden = true;
		getIndex().then((d) => {
			const fs = d.facilities;
			const tot = (k) => fs.reduce((s, f) => s + (f[k] || 0), 0);
			app.querySelector('[data-stat=games]').textContent = n(tot('games'));
			app.querySelector('[data-stat=teams]').textContent = n(tot('teams'));
			app.querySelector('[data-stat=divisions]').textContent = n(tot('divisions'));
			app.querySelector('[data-stat=facilities]').textContent = fs.length;
			renderFacList(fs);
			const q = $('#finder-q');
			q.addEventListener('input', () => renderFacList(filterFacs(fs, q.value)));
			$('#finder').addEventListener('submit', (e) => {
				e.preventDefault();
				const hits = filterFacs(fs, q.value);
				if (hits.length === 1) location.hash = `#/f/${hits[0].id}`;
				else document.getElementById('facilities').scrollIntoView({ behavior: 'smooth' });
			});
			$('#near-me').addEventListener('click', () => nearMe(fs));
		}).catch(() => { $('#fac-list').innerHTML = '<p class="muted">Facility list unavailable.</p>'; });
		let how = false;
		try { how = !!sessionStorage.getItem('scrollHow'); sessionStorage.removeItem('scrollHow'); } catch {}
		if (how) setTimeout(() => $('#how')?.scrollIntoView(), 50);
		else scrollTo(0, 0);
	}

	function filterFacs(fs, q) {
		q = q.trim().toLowerCase();
		if (!q) return fs;
		return fs.filter((f) => [f.city, f.state, f.stateName, f.name, f.address, f.label].join(' ').toLowerCase().includes(q));
	}

	function renderFacList(fs, distances) {
		const el = $('#fac-list');
		if (!el) return;
		const mine = +store.get('lps.facility');
		if (!fs.length) { el.innerHTML = '<p class="muted">No facilities match. Try a state like “Utah” or “TX”.</p>'; return; }
		const byState = {};
		for (const f of fs) (byState[f.stateName || f.state] ||= []).push(f);
		const groups = distances ? [['Nearest to you', fs]] : Object.entries(byState);
		el.innerHTML = groups.map(([state, list]) => `
			<div class="fac-group">
				<h3>${esc(state)}</h3>
				<div class="fac-grid">${list.map((f) => f.comingSoon ? `
					<div class="fac soon">
						<span class="pill gray">Coming soon</span>
						<strong>${esc(f.city)}<span>${esc(f.state)}</span></strong>
						<small>${esc(f.address)}</small>
					</div>` : `
					<a class="fac" href="#/f/${f.id}">
						${f.id === mine ? '<span class="pill">Your facility</span>' : ''}
						<strong>${esc(f.city)}<span>${esc(f.state)}</span></strong>
						<small>${esc(f.address)}</small>
						<span class="fac-meta">${distances ? `${Math.round(distances[f.id])} mi · ` : ''}${n(f.teams)} teams · ${n(f.divisions)} divisions</span>
					</a>`).join('')}
				</div>
			</div>`).join('');
	}

	function nearMe(fs) {
		const btn = $('#near-me');
		if (!navigator.geolocation) { btn.textContent = 'Location isn’t available in this browser'; return; }
		btn.textContent = 'Finding you…';
		navigator.geolocation.getCurrentPosition((p) => {
			const { latitude: la, longitude: lo } = p.coords;
			const R = 3959, rad = Math.PI / 180;
			const dist = {};
			for (const f of fs) {
				if (f.lat == null) { dist[f.id] = 1e9; continue; }
				const dLa = (f.lat - la) * rad, dLo = (f.lng - lo) * rad;
				const a = Math.sin(dLa / 2) ** 2 + Math.cos(la * rad) * Math.cos(f.lat * rad) * Math.sin(dLo / 2) ** 2;
				dist[f.id] = 2 * R * Math.asin(Math.sqrt(a));
			}
			renderFacList([...fs].sort((a, b) => dist[a.id] - dist[b.id]).slice(0, 6), dist);
			btn.textContent = '📍 Showing the closest facilities';
			document.getElementById('facilities').scrollIntoView({ behavior: 'smooth' });
		}, () => { btn.textContent = 'Couldn’t get your location. Search instead.'; });
	}

	// ---------- Facility ----------
	let current = null;
	function facilityView(id, tab, arg) {
		const fresh = !current || current.id !== id || !$('#fac-body');
		const shell = () => {
			app.innerHTML = '';
			app.append($('#tpl-facility').content.cloneNode(true));
			wireSomos(app);
		};
		if (fresh) { shell(); $('#fac-body').innerHTML = '<p class="loading">Loading schedules…</p>'; scrollTo(0, 0); }
		getFacility(id).then((f) => {
			current = f;
			store.set('lps.facility', id);
			document.title = `${facTitle(f)} · Let's Play Soccer`;
			if (fresh) {
				app.querySelector('[data-f=state]').textContent = `Let's Play Soccer · ${f.stateName || f.state}`;
				app.querySelector('[data-f=title]').textContent = f.city;
				app.querySelector('[data-f=address]').innerHTML = `${esc(f.address)}, ${esc(f.city)}, ${esc(f.state)} · <a href="tel:${esc(f.phone)}">${esc(f.phone)}</a>`;
				const sw = $('#fac-switch');
				sw.hidden = false;
				sw.textContent = `📍 ${f.city}, ${f.state}`;
				sw.onclick = () => { location.hash = '#/'; };
			}
			app.querySelectorAll('[data-tab]').forEach((a) => {
				a.href = `#/f/${id}/${a.dataset.tab}`;
				a.classList.toggle('on', a.dataset.tab === tab);
				a.setAttribute('aria-current', a.dataset.tab === tab ? 'page' : 'false');
			});
			const body = $('#fac-body');
			({ schedule: scheduleTab, standings: standingsTab, teams: teamsTab, info: infoTab }[tab] || scheduleTab)(f, body, arg);
		}).catch(() => {
			$('#fac-body').innerHTML = `<div class="empty"><strong>Schedules for this facility aren’t loaded yet.</strong><p>Check back soon.</p><a class="btn btn-blue" href="#/">All facilities</a></div>`;
		});
	}

	function gameRow(g, { showDiv = true, team } = {}) {
		const played = g.hs != null && g.as != null;
		const win = (a, b) => played && a > b ? ' win' : '';
		const mark = (name) => team && name === team ? ' me' : '';
		return `<li class="game${played ? ' done' : ''}">
			<div class="g-time"><strong>${fmtTime.format(at(g.at))}</strong><span>${esc(g.field || '')}</span></div>
			<div class="g-match">
				<span class="t home${win(g.hs, g.as)}${mark(g.home)}">${esc(g.home || 'TBD')}</span>
				${played ? `<span class="score">${g.hs}<i>–</i>${g.as}</span>` : '<span class="vs">vs</span>'}
				<span class="t away${win(g.as, g.hs)}${mark(g.away)}">${esc(g.away || 'TBD')}</span>
			</div>
			${showDiv ? `<a class="g-div" href="#/f/${current.id}/standings/${g.divId}">${esc(g.div)}</a>` : ''}
		</li>`;
	}

	// Schedule: one day at a time, every field, filterable by league type.
	function scheduleTab(f, body, day) {
		const days = [...new Set(f.allGames.map((g) => dayKey(g.at)))];
		if (!days.length) { body.innerHTML = '<div class="empty"><strong>No games on the schedule right now.</strong></div>'; return; }
		const today = todayKey();
		if (!days.includes(day)) day = days.find((d) => d >= today) || days[days.length - 1];
		const i = days.indexOf(day);
		const cls = store.get('lps.cls') || 'ALL';
		const games = f.allGames.filter((g) => dayKey(g.at) === day && (cls === 'ALL' || g.cls === cls));
		const classes = CLASS_ORDER.filter((c) => f.allGames.some((g) => g.cls === c && dayKey(g.at) === day));
		const near = days.slice(Math.max(0, i - 3), i + 4);
		body.innerHTML = `
			<div class="day-bar">
				<a class="day-step${i ? '' : ' off'}" href="#/f/${f.id}/schedule/${days[i - 1] || day}" aria-label="Previous day">‹</a>
				<div class="day-strip">${near.map((d) => `<a class="${d === day ? 'on' : ''}${d === today ? ' today' : ''}" href="#/f/${f.id}/schedule/${d}"><small>${fmtShort.format(at(d + 'T12:00')).split(',')[0]}</small><b>${+d.slice(8)}</b></a>`).join('')}</div>
				<a class="day-step${i < days.length - 1 ? '' : ' off'}" href="#/f/${f.id}/schedule/${days[i + 1] || day}" aria-label="Next day">›</a>
			</div>
			<div class="day-head">
				<h2>${fmtDay.format(at(day + 'T12:00'))}${day === today ? ' <span class="pill">Today</span>' : ''}</h2>
				<div class="chips">${['ALL', ...classes].map((c) => `<button data-cls="${c}" class="${c === cls ? 'on' : ''}">${c === 'ALL' ? 'All' : classLabel(c)}</button>`).join('')}</div>
			</div>
			${games.length ? `<ul class="games">${games.map((g) => gameRow(g)).join('')}</ul>` : '<p class="muted">No games for this league type on this day.</p>'}
			<p class="muted small">${n(f.allGames.length)} games on the schedule from ${fmtShort.format(at(days[0] + 'T12:00'))} to ${fmtShort.format(at(days[days.length - 1] + 'T12:00'))}.</p>`;
		body.querySelectorAll('[data-cls]').forEach((b) => b.addEventListener('click', () => { store.set('lps.cls', b.dataset.cls); scheduleTab(f, body, day); }));
		body.querySelector('.day-strip .on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
	}

	// Standings: pick a division (grouped by league type), see its table and every game.
	function standingsTab(f, body, divId) {
		const groups = CLASS_ORDER.concat([...new Set(f.divisions.map((d) => d.class))].filter((c) => !CLASS_ORDER.includes(c)))
			.map((c) => [c, f.divisions.filter((d) => d.class === c)]).filter(([, l]) => l.length);
		const d = f.divisions.find((x) => String(x.id) === String(divId)) || groups[0]?.[1][0];
		if (!d) { body.innerHTML = '<div class="empty"><strong>No active divisions right now.</strong></div>'; return; }
		const today = todayKey();
		const next = d.games.filter((g) => dayKey(g.at) >= today && g.hs == null);
		const past = d.games.filter((g) => g.hs != null).reverse();
		body.innerHTML = `
			<div class="standings-layout">
				<aside class="div-picker">
					<label class="sr-only" for="div-select">Division</label>
					<select id="div-select">${groups.map(([c, l]) => `<optgroup label="${esc(classLabel(c))}">${l.map((x) => `<option value="${x.id}"${x.id === d.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}</select>
					<div class="div-list">${groups.map(([c, l]) => `<div><h4>${esc(classLabel(c))}</h4>${l.map((x) => `<a href="#/f/${f.id}/standings/${x.id}" class="${x.id === d.id ? 'on' : ''}">${esc(x.name)}</a>`).join('')}</div>`).join('')}</div>
				</aside>
				<div class="div-main">
					<div class="div-title">
						<div><p class="kicker dark">${esc(classLabel(d.class))} · Season ${esc(d.season)}</p><h2>${esc(d.name)}</h2></div>
						<a class="btn btn-blue btn-sm" data-somos="register" href="#">Join this league</a>
					</div>
					${d.teams.length ? `<div class="table-wrap"><table class="table">
						<thead><tr><th>#</th><th class="l">Team</th><th>GP</th><th>W</th><th>L</th><th>T</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th></tr></thead>
						<tbody>${d.teams.map((t, i) => `<tr><td><span class="pos p${i + 1}">${t.pos ?? i + 1}</span></td><td class="l"><a href="#/f/${f.id}/teams/${encodeURIComponent(t.name)}">${esc(t.name)}</a></td><td>${t.gp ?? 0}</td><td>${t.w ?? 0}</td><td>${t.l ?? 0}</td><td>${t.t ?? 0}</td><td>${t.gf ?? 0}</td><td>${t.ga ?? 0}</td><td>${fmtGD((t.gf ?? 0) - (t.ga ?? 0))}</td><td><b>${t.pts ?? 0}</b></td></tr>`).join('')}</tbody>
					</table></div>
					<details class="how-points"><summary>How are points counted?</summary><p>A win is worth 10 points, a tie 5 and a loss 0. Teams also get 1 point per goal, up to 5 a game.</p></details>` : '<p class="muted">Teams are still signing up for this division.</p>'}
					<div class="div-games">
						<div><h3>Coming up</h3>${next.length ? `<ul class="games compact">${next.slice(0, 12).map((g) => dated(g)).join('')}</ul>` : '<p class="muted">No more games scheduled.</p>'}</div>
						<div><h3>Results</h3>${past.length ? `<ul class="games compact">${past.slice(0, 12).map((g) => dated(g)).join('')}</ul>` : '<p class="muted">No results yet.</p>'}</div>
					</div>
				</div>
			</div>`;
		wireSomos(body);
		$('#div-select').addEventListener('change', (e) => { location.hash = `#/f/${f.id}/standings/${e.target.value}`; });
		function dated(g) {
			return gameRow(g, { showDiv: false }).replace('<div class="g-time"><strong>', `<div class="g-time"><em>${fmtShort.format(at(g.at))}</em><strong>`);
		}
	}
	const fmtGD = (x) => (x > 0 ? '+' : '') + x;

	// Find my team: search team names, then that team's full schedule.
	function teamsTab(f, body, team) {
		if (team && f.teamNames.includes(team)) {
			const games = f.allGames.filter((g) => g.home === team || g.away === team);
			const divs = f.divisions.filter((d) => d.teams.some((t) => t.name === team));
			const today = todayKey();
			const next = games.find((g) => dayKey(g.at) >= today && g.hs == null);
			const rec = divs.map((d) => d.teams.find((t) => t.name === team)).filter(Boolean)[0];
			body.innerHTML = `
				<a class="back dark" href="#/f/${f.id}/teams">← Search teams</a>
				<div class="team-head">
					<div>
						<p class="kicker dark">${divs.map((d) => esc(d.name)).join(' · ')}</p>
						<h2>${esc(team)}</h2>
						${rec ? `<p class="record"><b>${rec.w}</b>W <b>${rec.l}</b>L <b>${rec.t}</b>T · <b>${rec.pts}</b> pts · ${ordinal(rec.pos)} place</p>` : ''}
					</div>
					${next ? `<div class="next-game"><small>Next game</small><strong>${fmtDay.format(at(next.at))}</strong><span>${fmtTime.format(at(next.at))} · ${esc(next.field || '')}</span><span>vs ${esc(next.home === team ? next.away : next.home)}</span></div>` : ''}
				</div>
				<ul class="games">${games.map((g) => gameRow(g, { showDiv: true, team }).replace('<div class="g-time"><strong>', `<div class="g-time"><em>${fmtShort.format(at(g.at))}</em><strong>`)).join('')}</ul>
				<div class="cta-band">
					<div><strong>Get this schedule on your phone</strong><span>Reminders before every game, schedule changes and team chat.</span></div>
					<a class="btn btn-red" data-somos="register" href="#">Get the app</a>
				</div>`;
			wireSomos(body);
			return;
		}
		body.innerHTML = `
			<div class="team-search">
				<h2>Find my team</h2>
				<p class="muted">${n(f.teamNames.length)} teams play at ${esc(f.city)} this season.</p>
				<input id="team-q" type="search" placeholder="Start typing your team name" autocomplete="off" value="${esc(team || '')}">
				<div id="team-hits" class="team-hits"></div>
			</div>`;
		const q = $('#team-q'), hits = $('#team-hits');
		const draw = () => {
			const v = q.value.trim().toLowerCase();
			const list = v ? f.teamNames.filter((t) => t.toLowerCase().includes(v)) : f.teamNames;
			hits.innerHTML = list.slice(0, 80).map((t) => `<a href="#/f/${f.id}/teams/${encodeURIComponent(t)}">${esc(t)}</a>`).join('') + (list.length > 80 ? `<p class="muted small">…and ${list.length - 80} more. Keep typing.</p>` : '') || '<p class="muted">No team by that name.</p>';
		};
		q.addEventListener('input', draw);
		draw();
		q.focus();
	}
	const ordinal = (x) => { const s = ['th', 'st', 'nd', 'rd'], v = x % 100; return x + (s[(v - 20) % 10] || s[v] || s[0]); };

	function infoTab(f, body) {
		const map = f.lat != null ? `https://www.google.com/maps?q=${f.lat},${f.lng}&z=15&output=embed` : `https://www.google.com/maps?q=${encodeURIComponent(`${f.address}, ${f.city}, ${f.state}`)}&output=embed`;
		const dir = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`Let's Play Soccer ${f.address}, ${f.city}, ${f.state}`)}`;
		const social = (u) => /facebook/.test(u) ? 'Facebook' : /instagram/.test(u) ? 'Instagram' : /youtube/.test(u) ? 'YouTube' : /tiktok/.test(u) ? 'TikTok' : 'X';
		body.innerHTML = `
			<div class="info-grid">
				<div class="info-card">
					<h3>Hours</h3>
					<dl class="hours">${(f.hours || []).map((h) => `<dt>${esc(h.day)}</dt><dd>${esc(h.open)} – ${esc(h.close)}</dd>`).join('') || '<dd>Call for hours</dd>'}</dl>
				</div>
				<div class="info-card">
					<h3>Contact</h3>
					<p>${esc(f.address)}<br>${esc(f.city)}, ${esc(f.state)}</p>
					<dl class="contact">
						<dt>Call</dt><dd><a href="tel:${esc(f.phone)}">${esc(f.phone)}</a></dd>
						${f.text ? `<dt>Text</dt><dd><a href="sms:${esc(f.text)}">${esc(f.text)}</a></dd>` : ''}
						<dt>Email</dt><dd><a href="mailto:${esc(f.email)}">${esc(f.email)}</a></dd>
					</dl>
					<div class="cta-row"><a class="btn btn-blue btn-sm" href="${dir}" target="_blank" rel="noopener">Directions ↗</a></div>
					${f.socials?.length ? `<p class="socials">${f.socials.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${social(u)}</a>`).join('')}</p>` : ''}
				</div>
				<div class="map"><iframe title="Map to Let's Play ${esc(f.city)}" loading="lazy" src="${map}"></iframe></div>
			</div>`;
	}

	// ---------- Shell ----------
	document.querySelector('[data-nav=how]').addEventListener('click', (e) => {
		if (location.hash.replace('#', '').replace('/', '')) { try { sessionStorage.setItem('scrollHow', '1'); } catch {} return; }
		e.preventDefault();
		$('#how')?.scrollIntoView({ behavior: 'smooth' });
	});
	wireSomos(document);
	getIndex().then((d) => {
		const when = new Date(d.scrapedAt);
		$('#data-note').textContent = `Schedules and standings copied from letsplaysoccer.com on ${when.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.`;
	}).catch(() => {});
	route();
})();
