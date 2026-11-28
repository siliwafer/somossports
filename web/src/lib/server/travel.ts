/**
 * Drive times for "leave now" alerts.
 *
 *  - Where: each event's address is looked up once and cached on the event.
 *    With GOOGLE_MAPS_API_KEY set, Google's Geocoding API; otherwise
 *    OpenStreetMap's Nominatim.
 *  - From: the device's location when the app shares it (it stays on this
 *    server unless Google is configured), else the home address the person
 *    chose to save in Settings, which is looked up the same way and so is
 *    sent to that geocoder once.
 *  - How long: with GOOGLE_MAPS_API_KEY, Google's Routes API with live
 *    traffic. Without it, an estimate from the straight-line distance
 *    (roads are about 1.3 times longer, at about 30 mph, plus 5 minutes to
 *    park), which keeps the user's location on this server.
 */
import { get, run, now } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest } from './errors.ts';
import { requireEvent } from './events.ts';
import type { DriveTime } from '../types.ts';

const env = (k: string) => process.env[k]?.trim() || '';
type Point = { lat: number; lng: number };

export async function geocode(address: string): Promise<Point | null> {
	try {
		if (env('GOOGLE_MAPS_API_KEY')) {
			const r = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${env('GOOGLE_MAPS_API_KEY')}`);
			const j = (await r.json()) as { results?: { geometry: { location: Point } }[] };
			return j.results?.[0]?.geometry.location ?? null;
		}
		const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(address)}`, {
			headers: { 'user-agent': 'SomosSports/1.0 (team schedule app)' }
		});
		const j = (await r.json()) as { lat: string; lon: string }[];
		return j[0] ? { lat: Number(j[0].lat), lng: Number(j[0].lon) } : null;
	} catch (err) {
		console.error('[travel] geocode failed', err);
		return null;
	}
}

async function eventPoint(e: { id: string; address: string | null; location_name: string | null; lat?: number | null; lng?: number | null; geocoded_at?: string | null }) {
	if (e.lat != null && e.lng != null) return { lat: Number(e.lat), lng: Number(e.lng) };
	if (e.geocoded_at) return null; // looked up before and not found
	const q = e.address ?? e.location_name;
	if (!q) return null;
	const p = await geocode(q);
	await run('UPDATE events SET lat = ?, lng = ?, geocoded_at = ? WHERE id = ?', p?.lat ?? null, p?.lng ?? null, now(), e.id);
	return p;
}

function km(a: Point, b: Point) {
	const rad = (d: number) => (d * Math.PI) / 180;
	const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.sqrt(h));
}

async function trafficMinutes(from: Point, to: Point, arriveBy: string): Promise<{ minutes: number; km: number } | null> {
	if (!env('GOOGLE_MAPS_API_KEY')) return null;
	try {
		const departure = new Date(Math.max(Date.now() + 60_000, Date.parse(arriveBy) - 3600_000)).toISOString();
		const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'x-goog-api-key': env('GOOGLE_MAPS_API_KEY'), 'x-goog-fieldmask': 'routes.duration,routes.distanceMeters' },
			body: JSON.stringify({
				origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
				destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
				travelMode: 'DRIVE',
				routingPreference: 'TRAFFIC_AWARE',
				departureTime: departure
			})
		});
		const j = (await r.json()) as { routes?: { duration: string; distanceMeters: number }[] };
		const route = j.routes?.[0];
		return route ? { minutes: Math.ceil(parseInt(route.duration) / 60), km: route.distanceMeters / 1000 } : null;
	} catch (err) {
		console.error('[travel] routes failed', err);
		return null;
	}
}

/** How long to drive to an event, and when to leave. */
export async function driveTime(user: SessionUser, eventId: string, at: { lat?: unknown; lng?: unknown }): Promise<DriveTime | null> {
	const e = (await requireEvent(user, eventId)) as Awaited<ReturnType<typeof requireEvent>> & { lat?: number | null; lng?: number | null; geocoded_at?: string | null };
	if (e.status === 'cancelled') return null;
	let from: Point | null = null;
	let source: DriveTime['from'] = 'device';
	const lat = Number(at.lat);
	const lng = Number(at.lng);
	if (at.lat !== undefined && at.lat !== null && at.lat !== '' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) from = { lat, lng };
	else {
		const home = await get<{ home_lat: number | null; home_lng: number | null }>('SELECT home_lat, home_lng FROM users WHERE id = ?', user.id);
		if (home?.home_lat != null && home.home_lng != null) from = { lat: Number(home.home_lat), lng: Number(home.home_lng) };
		source = 'home';
	}
	if (!from) return null;
	const to = await eventPoint(e);
	if (!to) return null;
	const arriveBy = e.arrive_at ?? e.starts_at;
	const traffic = await trafficMinutes(from, to, arriveBy);
	// Without live traffic: city speed for the first stretch, highway speed after.
	const dist = traffic?.km ?? km(from, to) * 1.25;
	const minutes = traffic?.minutes ?? Math.max(5, roughMinutes(from, to));
	return {
		eventId,
		minutes,
		km: Math.round(dist * 10) / 10,
		leaveAt: new Date(Date.parse(arriveBy) - minutes * 60_000).toISOString(),
		arriveBy,
		source: traffic ? 'traffic' : 'estimate',
		from: source
	};
}

/** Where drive times start when the device doesn't share its location. */
export async function setHomeAddress(user: SessionUser, address: unknown) {
	const a = typeof address === 'string' ? address.trim().slice(0, 200) : '';
	if (!a) {
		await run('UPDATE users SET home_address = NULL, home_lat = NULL, home_lng = NULL WHERE id = ?', user.id);
		return { homeAddress: null };
	}
	const p = await geocode(a);
	if (!p) throw badRequest('We couldn’t find that address');
	await run('UPDATE users SET home_address = ?, home_lat = ?, home_lng = ? WHERE id = ?', a, p.lat, p.lng, user.id);
	return { homeAddress: a };
}

// ---------- Travel games (the schedule's "Travel" filter) ----------

/** Over this many minutes by car from home counts as travel. */
export const TRAVEL_MINUTES = 180;

/**
 * A rough drive time for long distances, from the straight line: roads are
 * about 1.25 times longer, the first 30 km at city speed, the rest at highway
 * speed. Good enough to tell a local game from an overnight one.
 */
export function roughMinutes(from: Point, to: Point) {
	const road = km(from, to) * 1.25;
	return Math.round(road <= 30 ? (road / 50) * 60 + 5 : 36 + ((road - 30) / 100) * 60 + 5);
}

/** Where this person's family lives: their saved home address, else a guardian's. */
export async function homePoint(user: SessionUser): Promise<Point | null> {
	const row = await get<{ home_lat: number | null; home_lng: number | null }>(
		`SELECT home_lat, home_lng FROM users WHERE id = ? AND home_lat IS NOT NULL
		 UNION ALL SELECT home_lat, home_lng FROM users WHERE household_id = ? AND player_id IS NULL AND home_lat IS NOT NULL
		 LIMIT 1`,
		user.id,
		user.householdId ?? '-'
	);
	return row?.home_lat != null && row.home_lng != null ? { lat: Number(row.home_lat), lng: Number(row.home_lng) } : null;
}

// Events whose address hasn't been looked up yet are looked up in the background,
// one a second (Nominatim's limit), so the list never waits on it.
const queue = ((globalThis as typeof globalThis & { __tlGeo?: { ids: Set<string>; running: boolean } }).__tlGeo ??= { ids: new Set(), running: false });

export function geocodeLater(eventIds: string[]) {
	if (process.env.NODE_ENV === 'test' || process.env.SOMOSSPORTS_NO_GEOCODE) return;
	for (const i of eventIds.slice(0, 20)) queue.ids.add(i);
	if (queue.running) return;
	queue.running = true;
	(async () => {
		while (queue.ids.size) {
			const [next] = queue.ids;
			queue.ids.delete(next);
			const e = await get<{ id: string; address: string | null; location_name: string | null; lat: number | null; lng: number | null; geocoded_at: string | null }>(
				'SELECT id, address, location_name, lat, lng, geocoded_at FROM events WHERE id = ?',
				next
			);
			if (e && !e.geocoded_at) {
				await eventPoint(e);
				if (!env('GOOGLE_MAPS_API_KEY')) await new Promise((r) => setTimeout(r, 1100));
			}
		}
	})()
		.catch((err) => console.error('[travel] background geocode failed', err))
		.finally(() => (queue.running = false));
}
