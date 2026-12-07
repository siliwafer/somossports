/**
 * Public league pages: an organization can publish its leagues' schedules,
 * brackets and standings at /l/<slug> for its website. Only team names,
 * game times, fields and scores are shown: never players, families or
 * street addresses.
 */
import { all, get, run } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { orgRoles } from './orgs.ts';
import { standings } from './scores.ts';
import type { PublicOrg } from '../types.ts';

const slugify = (s: string) =>
	s
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[^\w\s-]/g, '')
		.trim()
		.replace(/[\s_]+/g, '-')
		.replace(/-+/g, '-')
		.slice(0, 50);

/** Turn the public page on or off, choosing its address. */
export async function setPublic(user: SessionUser, orgId: string, input: { public?: unknown; slug?: unknown }) {
	if (!(await orgRoles(user.id, orgId)).includes('admin')) throw forbidden('Only organization admins can publish its pages');
	const org = await get<{ name: string; slug: string | null }>('SELECT name, slug FROM organizations WHERE id = ?', orgId);
	if (!org) throw notFound('Organization not found');
	let slug = typeof input.slug === 'string' && input.slug.trim() ? slugify(input.slug) : (org.slug ?? slugify(org.name));
	if (slug.length < 3) throw badRequest('The address needs at least 3 letters or numbers');
	if (!org.slug || slug !== org.slug) {
		const base = slug;
		for (let n = 2; await get('SELECT 1 FROM organizations WHERE slug = ? AND id != ?', slug, orgId); n++) {
			if (typeof input.slug === 'string' && input.slug.trim()) throw badRequest('That address is taken');
			slug = `${base}-${n}`;
		}
	}
	await run('UPDATE organizations SET slug = ?, public = ? WHERE id = ?', slug, input.public === false ? 0 : 1, orgId);
	return { slug, public: input.public !== false };
}

export async function publicOrg(slug: string): Promise<PublicOrg> {
	const o = await get<{ id: string; name: string; city: string | null; about: string | null; slug: string }>('SELECT id, name, city, about, slug FROM organizations WHERE slug = ? AND public = 1', slug);
	if (!o) throw notFound('No public league page here');
	const leagues = await all<{ id: string; name: string; sport: string; season: string; registration_open: number }>(
		'SELECT id, name, sport, season, registration_open FROM leagues WHERE org_id = ? ORDER BY created_at DESC',
		o.id
	);
	const zone = await get<{ tz: string }>(
		`SELECT t.timezone tz FROM leagues l JOIN divisions d ON d.league_id = l.id JOIN division_teams dt ON dt.division_id = d.id JOIN teams t ON t.id = dt.team_id
		 WHERE l.org_id = ? GROUP BY t.timezone ORDER BY COUNT(*) DESC LIMIT 1`,
		o.id
	);
	const out: PublicOrg = { name: o.name, city: o.city, about: o.about, slug: o.slug, timeZone: zone?.tz || 'America/Los_Angeles', leagues: [] };
	for (const l of leagues) {
		const divisions = await all<{ id: string; name: string; age_group: string | null; gender: string; format: 'single_elim' | 'round_robin' }>(
			'SELECT id, name, age_group, gender, format FROM divisions WHERE league_id = ? ORDER BY created_at',
			l.id
		);
		const ds = [];
		for (const d of divisions) {
			const teams = (await all<{ name: string }>("SELECT t.name FROM division_teams dt JOIN teams t ON t.id = dt.team_id WHERE dt.division_id = ? AND dt.status = 'accepted' ORDER BY t.name", d.id)).map((t) => t.name);
			const games = await all<{ round: number; starts_at: string | null; location_name: string | null; home: string | null; away: string | null; home_score: number | null; away_score: number | null; status: 'scheduled' | 'final' | 'cancelled' }>(
				`SELECT m.round, m.starts_at, m.location_name, h.name home, a.name away, m.home_score, m.away_score, m.status
				 FROM matches m LEFT JOIN teams h ON h.id = m.home_team_id LEFT JOIN teams a ON a.id = m.away_team_id
				 WHERE m.division_id = ? ORDER BY m.round, m.slot`,
				d.id
			);
			ds.push({
				id: d.id,
				name: d.name,
				ageGroup: d.age_group,
				gender: d.gender,
				format: d.format,
				teams,
				games: games.map((g) => ({
					round: Number(g.round),
					startsAt: g.starts_at,
					locationName: g.location_name,
					home: g.home,
					away: g.away,
					homeScore: g.home_score === null ? null : Number(g.home_score),
					awayScore: g.away_score === null ? null : Number(g.away_score),
					status: g.status
				})),
				standings: d.format === 'round_robin' ? await standings(d.id) : []
			});
		}
		out.leagues.push({ id: l.id, name: l.name, sport: l.sport, season: l.season, registrationOpen: !!l.registration_open, divisions: ds });
	}
	return out;
}

/** Published league pages and ticket sales still to come, for the sitemap. */
export async function publicSitemap() {
	const leagues = await all<{ slug: string; lastmod: string | null }>(
		`SELECT o.slug, (SELECT MAX(CASE WHEN m.status = 'final' THEN m.starts_at END) FROM matches m JOIN divisions d ON d.id = m.division_id JOIN leagues l ON l.id = d.league_id WHERE l.org_id = o.id) lastmod
		 FROM organizations o WHERE o.public = 1 AND o.slug IS NOT NULL AND o.trust != 'frozen' ORDER BY o.slug`
	);
	const tickets = await all<{ code: string; lastmod: string }>(
		`SELECT e.code, e.updated_at lastmod FROM ticket_events e JOIN organizations o ON o.id = e.org_id
		 WHERE e.status = 'on_sale' AND e.starts_at > ? AND o.trust != 'frozen' ORDER BY e.starts_at LIMIT 5000`,
		new Date().toISOString()
	);
	return { leagues, tickets };
}
