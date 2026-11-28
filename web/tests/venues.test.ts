import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { seed } from '../scripts/seed.ts';
import { get, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { addOrgRole, orgDetail } from '../src/lib/server/orgs.ts';
import { createVenue, venueDetail, updateVenue, deleteVenue, listVenues, setVenueImage, venueImage, imageSize, createSection, updateSection, deleteSection, setSeats } from '../src/lib/server/venues.ts';
import { blockSeats, rowSeats, nextLabel, blockCorners, inPolygon } from '../src/lib/seating.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(who.includes('@') ? who : `${who}@demo.somossports.com`))!.id))!;
const orgId = async () => (await get<{ id: string }>("SELECT id FROM organizations WHERE name = 'San Mateo Parks & Rec'"))!.id;

/** A tiny valid PNG of the given size (one gray pixel row repeated). */
function png(w: number, h: number) {
	const crc = (buf: Buffer) => {
		let c = ~0;
		for (const b of buf) {
			c ^= b;
			for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
		}
		return ~c >>> 0;
	};
	const chunk = (type: string, data: Buffer) => {
		const len = Buffer.alloc(4);
		len.writeUInt32BE(data.length);
		const td = Buffer.concat([Buffer.from(type), data]);
		const c = Buffer.alloc(4);
		c.writeUInt32BE(crc(td));
		return Buffer.concat([len, td, c]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(w, 0);
	ihdr.writeUInt32BE(h, 4);
	ihdr[8] = 8;
	ihdr[9] = 0;
	const raw = Buffer.alloc((w + 1) * h, 0x80);
	for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('seating geometry: labels, rows and blocks', () => {
	assert.equal(nextLabel('A', 0), 'A');
	assert.equal(nextLabel('A', 25), 'Z');
	assert.equal(nextLabel('A', 26), 'AA');
	assert.equal(nextLabel('Z', 1), 'AA');
	assert.equal(nextLabel('aa', 1), 'ab');
	assert.equal(nextLabel('5', 3), '8');
	const row = rowSeats('C', [0.1, 0.5], [0.5, 0.5], 5);
	assert.deepEqual(row.map((s) => s.seat), ['1', '2', '3', '4', '5']);
	assert.equal(row[0].x, 0.1);
	assert.equal(row[4].x, 0.5);
	assert.equal(row[2].x, 0.3);
	const odd = rowSeats('C', [0, 0], [1, 0], 3, { firstSeat: 1, step: 2, reverse: true });
	assert.deepEqual(odd.map((s) => s.seat), ['5', '3', '1']);
	const quad = blockCorners([
		[0.2, 0.2],
		[0.6, 0.2],
		[0.6, 0.4],
		[0.2, 0.4]
	]);
	const block = blockSeats(quad, 4, 10, { firstRow: 'A' });
	assert.equal(block.length, 40);
	assert.deepEqual([...new Set(block.map((s) => s.row))], ['A', 'B', 'C', 'D']);
	assert.ok(block.every((s) => inPolygon([s.x, s.y], quad)), 'every seat lands inside the block');
	// Bounding box for other shapes.
	assert.deepEqual(blockCorners([[0.1, 0.3], [0.5, 0.1], [0.9, 0.3], [0.7, 0.6], [0.3, 0.6]]), [[0.1, 0.1], [0.9, 0.1], [0.9, 0.6], [0.1, 0.6]]);
});

test('image sizes come from the file, not the client', () => {
	assert.deepEqual(imageSize(png(640, 360)), { type: 'image/png', width: 640, height: 360 });
	// A minimal JPEG header: SOI, APP0, SOF0 with 480x320.
	const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0x40, 0x01, 0xe0, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
	assert.deepEqual(imageSize(jpeg), { type: 'image/jpeg', width: 480, height: 320 });
	assert.equal(imageSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
});

test('venues: admins and ticketing staff build a seating chart; other staff only see it', async () => {
	const admin = await as('rec.admin');
	const org = await orgId();
	const ana = await as('ana');

	await assert.rejects(createVenue(ana, org, { name: 'Nope' }), ApiError, 'families cannot add venues');
	await assert.rejects(createVenue(admin, org, { name: '  ' }), ApiError);
	let v = await createVenue(admin, org, { name: 'Central Park Stadium', address: '50 E 5th Ave, San Mateo' });
	assert.equal(v.canManage, true);
	assert.equal(v.hasChart, false);
	assert.equal(v.imageUrl, null);

	// The chart image: JPEG/PNG only, size read from the file.
	await assert.rejects(setVenueImage(admin, v.id, Buffer.from('not an image').toString('base64')), ApiError);
	v = await setVenueImage(admin, v.id, `data:image/png;base64,${png(1200, 800).toString('base64')}`);
	assert.equal(v.imageWidth, 1200);
	assert.equal(v.imageHeight, 800);
	assert.ok(v.imageUrl?.startsWith(`/api/v1/venues/${v.id}/image?v=`));
	assert.equal((await venueImage(v.id))?.type, 'image/png');

	// A reserved section filled with a block of seats, and a general-admission lawn.
	const corners: [number, number][] = [
		[0.1, 0.1],
		[0.45, 0.1],
		[0.45, 0.3],
		[0.1, 0.3]
	];
	await assert.rejects(createSection(admin, v.id, { name: 'Bad', points: [[0.1, 0.1], [0.2, 0.2]] }), ApiError, 'needs three points');
	await assert.rejects(createSection(admin, v.id, { name: 'Bad', points: [[0.1, 0.1], [0.2, 0.2], [1.4, 0.2]] }), ApiError, 'points are fractions');
	await assert.rejects(createSection(admin, v.id, { name: 'Lawn', kind: 'ga', points: corners }), ApiError, 'GA needs a capacity');
	v = await createSection(admin, v.id, { name: '101', kind: 'reserved', color: '#E0592A', points: corners });
	const s101 = v.sections.find((s) => s.name === '101')!;
	assert.equal(s101.color, '#e0592a');
	v = await createSection(admin, v.id, { name: 'Lawn', kind: 'ga', capacity: 500, points: [[0.6, 0.6], [0.9, 0.6], [0.9, 0.9], [0.6, 0.9]] });
	await assert.rejects(setSeats(admin, v.sections.find((s) => s.name === 'Lawn')!.id, [{ row: 'A', seat: '1', x: 0.7, y: 0.7 }]), ApiError, 'GA has no seats');

	const seats = blockSeats(corners as never, 5, 12);
	v = await setSeats(admin, s101.id, seats);
	assert.equal(v.sections.find((s) => s.id === s101.id)!.seats.length, 60);
	assert.equal(v.capacity, 560);
	await assert.rejects(setSeats(admin, s101.id, [seats[0], seats[0]]), ApiError, 'no duplicate seats');
	await assert.rejects(setSeats(admin, s101.id, [{ ...seats[0], x: 2 }]), ApiError);

	// Moving seats and adding a wheelchair spot keeps the ids of seats that stay.
	const before = new Map(v.sections.find((s) => s.id === s101.id)!.seats.map((s) => [`${s.row}-${s.seat}`, s.id]));
	const moved = seats.filter((s) => s.row !== 'E').map((s) => ({ ...s, y: s.y + 0.01 }));
	moved.push({ row: 'E', seat: 'W1', x: 0.12, y: 0.29, accessible: true });
	v = await setSeats(admin, s101.id, moved);
	const after = v.sections.find((s) => s.id === s101.id)!.seats;
	assert.equal(after.length, 49);
	assert.equal(after.find((s) => s.row === 'A' && s.seat === '1')!.id, before.get('A-1'));
	assert.ok(after.find((s) => s.seat === 'W1')!.accessible);
	assert.ok(!after.some((s) => s.row === 'E' && s.seat === '1'));

	// Turning a section into general admission drops its seats.
	v = await updateSection(admin, s101.id, { kind: 'ga', capacity: 80, name: '101 GA' });
	const s = v.sections.find((x) => x.id === s101.id)!;
	assert.equal(s.kind, 'ga');
	assert.equal(s.capacity, 80);
	assert.equal(s.seats.length, 0);

	// A ticketing staffer can edit; a scanner and a scheduler only see it.
	await addOrgRole(admin, org, 'coach.sam@demo.somossports.com', 'ticketing');
	await addOrgRole(admin, org, 'ana@demo.somossports.com', 'scanner');
	await assert.rejects(addOrgRole(admin, org, 'ana@demo.somossports.com', 'owner'), ApiError);
	const sam = await as('coach.sam');
	const scanner = await as('ana');
	v = await updateVenue(sam, v.id, { name: 'Central Park Field' });
	assert.equal(v.name, 'Central Park Field');
	const seen = await venueDetail(scanner, v.id);
	assert.equal(seen.canManage, false);
	assert.equal(seen.sections.length, 2);
	await assert.rejects(updateVenue(scanner, v.id, { name: 'x' }), ApiError);
	await assert.rejects(deleteSection(scanner, s101.id), ApiError);
	const detail = await orgDetail(scanner, org);
	assert.equal(detail.canScan, true);
	assert.equal(detail.canTicket, false);
	assert.ok(detail.venues.some((x) => x.id === v.id));
	assert.ok((await orgDetail(sam, org)).canTicket);
	// Someone with no role here sees nothing.
	const dana = await as('coach.dana');
	await assert.rejects(venueDetail(dana, v.id), ApiError);
	await assert.rejects(listVenues(dana, org), ApiError);
	assert.deepEqual((await orgDetail(dana, org)).venues, []);

	v = await deleteSection(admin, s101.id);
	assert.equal(v.sections.length, 1);
	await deleteVenue(admin, v.id);
	assert.ok(!(await listVenues(admin, org)).some((x) => x.id === v.id));
});
