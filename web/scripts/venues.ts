/**
 * Demo venue: Central Park Stadium for San Mateo Parks & Rec, with a drawn
 * top-down chart (a field, stands on both sidelines, lawns behind the goals),
 * six reserved sections of seats and two general-admission lawns.
 */
import type { SessionUser } from '../src/lib/server/auth.ts';
import { createVenue, setVenueImage, createSection, setSeats } from '../src/lib/server/venues.ts';
import { blockSeats } from '../src/lib/seating.ts';
import { createTicketEvent, setPricing, updateTicketEvent } from '../src/lib/server/tickets.ts';
import type { ChartPoint } from '../src/lib/types.ts';
import { Canvas } from '../src/lib/server/png.ts';

const quad = (x0: number, y0: number, x1: number, y1: number, slant = 0): [ChartPoint, ChartPoint, ChartPoint, ChartPoint] => [
	[x0, y0],
	[x1, y0],
	[x1 + slant, y1],
	[x0 - slant, y1]
];

/** The stadium's sections: [name, front-left, front-right, back-right, back-left] (front faces the field). */
export function stadiumLayout() {
	const top: [string, ChartPoint[]][] = [];
	const bottom: [string, ChartPoint[]][] = [];
	const cols = [
		[0.2, 0.39],
		[0.405, 0.595],
		[0.61, 0.8]
	];
	cols.forEach(([a, b], i) => {
		// Top stands: the front row is at the bottom edge, facing the field.
		const t = quad(a, 0.06, b, 0.22, 0);
		top.push([`${101 + i}`, [t[3], t[2], t[1], t[0]]]);
		bottom.push([`${106 - i}`, quad(a, 0.78, b, 0.94, 0)]);
	});
	return { top, bottom, lawns: [['North Lawn', quad(0.03, 0.3, 0.13, 0.7)], ['South Lawn', quad(0.87, 0.3, 0.97, 0.7)]] as [string, ChartPoint[]][] };
}

export function stadiumChart() {
	const c = new Canvas(1600, 1000, '#eef0ec');
	const { top, bottom, lawns } = stadiumLayout();
	// Concourse ring and field.
	c.rect(0.17, 0.03, 0.83, 0.97, '#d9dcd5');
	c.rect(0.16, 0.25, 0.84, 0.75, '#3f8f4a');
	for (let i = 0; i < 10; i++) if (i % 2) c.rect(0.16 + i * 0.068, 0.25, 0.16 + (i + 1) * 0.068, 0.75, '#47995a');
	c.frame(0.18, 0.28, 0.82, 0.72, 4, '#ffffff');
	c.rect(0.4985, 0.28, 0.5015, 0.72, '#ffffff');
	c.frame(0.18, 0.4, 0.24, 0.6, 4, '#ffffff');
	c.frame(0.76, 0.4, 0.82, 0.6, 4, '#ffffff');
	for (const [, pts] of [...top, ...bottom]) c.poly(pts, '#9aa3ad');
	for (const [, pts] of lawns) c.poly(pts, '#8fc27a');
	return c.png();
}

export async function seedVenue(admin: SessionUser, orgId: string) {
	let v = await createVenue(admin, orgId, { name: 'Central Park Stadium', address: '50 E 5th Ave, San Mateo, CA 94401' });
	await setVenueImage(admin, v.id, stadiumChart().toString('base64'));
	const { top, bottom, lawns } = stadiumLayout();
	const colors = ['#2f6fde', '#e0592a', '#2f6fde'];
	for (const [i, [name, pts]] of [...top, ...bottom].entries()) {
		v = await createSection(admin, v.id, { name, kind: 'reserved', color: colors[i % 3], points: pts });
		const sec = v.sections.find((s) => s.name === name)!;
		const seats = blockSeats(pts as never, 8, 18);
		// The front row's end seats are wheelchair spaces.
		for (const s of seats) if (s.row === 'A' && (s.seat === '1' || s.seat === '18')) s.accessible = true;
		v = await setSeats(admin, sec.id, seats);
	}
	for (const [name, pts] of lawns) v = await createSection(admin, v.id, { name, kind: 'ga', color: '#1f9d6b', capacity: 300, points: pts });

	// Tickets on sale for a showcase game in ten days: midfield sections cost more, the lawns are cheap.
	const starts = new Date(Date.now() + 10 * 86400_000);
	starts.setUTCHours(2, 0, 0, 0);
	const ev = await createTicketEvent(admin, orgId, { venueId: v.id, title: 'Spring Showcase: Thunder vs Hawks', startsAt: starts.toISOString(), description: 'Bring the family. Food trucks on the North Lawn.' });
	const byName = (n: string) => v.sections.find((s) => s.name === n)!.id;
	await setPricing(admin, ev.id, {
		tiers: [
			{ key: 'mid', name: 'Midfield', priceCents: 1800, color: '#e0592a' },
			{ key: 'side', name: 'Sideline', priceCents: 1200, color: '#2f6fde' },
			{ key: 'lawn', name: 'Lawn', priceCents: 600, color: '#1f9d6b' },
			{ key: 'lotA', name: 'Lot A (by the gate)', kind: 'parking', priceCents: 1000, color: '#6b7280', capacity: 120 },
			{ key: 'overflow', name: 'Overflow lot', kind: 'parking', priceCents: 500, color: '#8a4fd8', capacity: 300 }
		],
		sections: { [byName('102')]: 'mid', [byName('105')]: 'mid', [byName('101')]: 'side', [byName('103')]: 'side', [byName('104')]: 'side', [byName('106')]: 'side', [byName('North Lawn')]: 'lawn', [byName('South Lawn')]: 'lawn' }
	});
	await updateTicketEvent(admin, ev.id, { status: 'on_sale' });

	// A gym with no seating chart: general admission by type, a limit for the room, and one parking lot.
	const gym = await createVenue(admin, orgId, { name: 'Recreation Center Gym', address: '2645 Alameda de las Pulgas, San Mateo, CA 94403' });
	const finals = new Date(Date.now() + 6 * 86400_000);
	finals.setUTCHours(1, 0, 0, 0);
	const fe = await createTicketEvent(admin, orgId, { venueId: gym.id, title: 'Winter Basketball Finals', startsAt: finals.toISOString(), description: 'All four championship games, back to back.' });
	await setPricing(admin, fe.id, {
		tiers: [
			{ key: 'adult', name: 'Adult', kind: 'admission', priceCents: 800, color: '#2f6fde' },
			{ key: 'child', name: 'Child (12 and under)', kind: 'admission', priceCents: 400, color: '#1f9d6b' },
			{ key: 'senior', name: 'Senior (65+)', kind: 'admission', priceCents: 500, color: '#d4a017' },
			{ key: 'lot', name: 'Gym lot', kind: 'parking', priceCents: 500, color: '#6b7280', capacity: 80 }
		],
		sections: {}
	});
	await updateTicketEvent(admin, fe.id, { admissionCapacity: 350, status: 'on_sale' });
	return v;
}
