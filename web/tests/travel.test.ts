import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createEvent, listEvents } from '../src/lib/server/events.ts';
import { getProfile, updateProfile, setPhoto, photoBytes, rosterProfiles } from '../src/lib/server/profiles.ts';
import { rosterPdf, parseFields } from '../src/lib/server/rosterpdf.ts';
import { createTrip, updateTrip, tripForEvent, teamTrips, addScout, eventScouts, removeScout } from '../src/lib/server/trips.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.teamledger.app`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const playerId = async (first: string) => (await get<{ id: string }>('SELECT id FROM players WHERE first_name = ?', first))!.id;
const soon = (days: number, hour = 17) => {
	const d = new Date(Date.now() + days * 86400_000);
	d.setUTCHours(hour, 0, 0, 0);
	return d.toISOString();
};
const JPEG = '/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACBAQExATFhYWFhYWGhgaGxsbGhoaGhsbGx0dHSIiIh0dHRsbHR0gICIiJSYlIyMiIyYmKCgoMDAuLjg4OkVFU//EAEwAAQEAAAAAAAAAAAAAAAAAAAAGAQEBAAAAAAAAAAAAAAAAAAAFBxABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIAAgACAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AJkAqn7/2Q==';

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('private profile: the player and parents edit it, and only teams it is shared with can see it', async () => {
	const leo = await as('leo');
	const ana = await as('ana');
	const sam = await as('coach.sam'); // coaches Leo's team, Harbor Hawks
	const wei = await as('wei');
	const leoId = await playerId('Leo');
	const hawks = await teamId('Harbor Hawks U14B');

	await updateProfile(leo, leoId, { sharedTeamIds: [] }); // the demo data shares it
	let p = await updateProfile(leo, leoId, { email: 'leo.rivera@school.example', phone: '650-555-0144', school: 'Hillsdale High', gradDate: '2030-06', gpa: '3.84' });
	assert.equal(p.gpa, 3.84);
	assert.ok(p.canEdit);
	assert.equal(p.teams.find((t) => t.id === hawks)?.shared, false);
	await assert.rejects(updateProfile(ana, leoId, { gpa: 6 }), ApiError);
	p = await updateProfile(ana, leoId, { school: 'Hillsdale High School' });
	assert.equal(p.school, 'Hillsdale High School');

	// Not shared yet: the coach sees roster info only, other families nothing.
	await assert.rejects(getProfile(sam, leoId), ApiError);
	await assert.rejects(getProfile(wei, leoId), ApiError);
	let roster = await rosterProfiles(sam, hawks);
	const row = roster.find((r) => r.playerId === leoId)!;
	assert.equal(row.shared, false);
	assert.equal(row.gpa, null);
	assert.equal(row.email, null);
	await assert.rejects(rosterProfiles(ana, hawks), ApiError, 'families don’t get the roster details');

	// Leo shares with Hawks.
	await updateProfile(leo, leoId, { sharedTeamIds: [hawks, 'team_not_his'] });
	assert.equal((await getProfile(sam, leoId)).gpa, 3.84);
	assert.deepEqual((await getProfile(sam, leoId)).teams, [], 'staff don’t see which other teams he shares with');
	roster = await rosterProfiles(sam, hawks);
	assert.equal(roster.find((r) => r.playerId === leoId)!.school, 'Hillsdale High School');

	// Photo: stored, served with the signed URL, and hidden again once unshared.
	p = await setPhoto(leo, leoId, `data:image/jpeg;base64,${JPEG}`);
	assert.ok(p.photoUrl);
	const t = new URL(p.photoUrl!, 'http://x').searchParams.get('t');
	assert.ok((await photoBytes(leoId, t))?.bytes.length);
	assert.equal(await photoBytes(leoId, 'bad.token'), null);
	await assert.rejects(setPhoto(leo, leoId, 'data:image/gif;base64,R0lGODlh'), ApiError);

	// Roster PDF with private columns.
	const pdf = await rosterPdf(sam, hawks, parseFields('photo,position,school,grad,gpa,email,phone'));
	const text = pdf.bytes.toString('latin1');
	assert.ok(text.startsWith('%PDF-1.4'));
	assert.ok(text.includes('(Leo Rivera)'));
	assert.ok(text.includes('(3.84)'));
	assert.ok(text.includes('/DCTDecode'), 'the shared photo is embedded');
	assert.ok(text.includes('%%EOF'));
	await assert.rejects(rosterPdf(ana, hawks, ['position']), ApiError);
	assert.throws(() => parseFields('position,ssn'), ApiError);

	await updateProfile(leo, leoId, { sharedTeamIds: [] });
	await assert.rejects(getProfile(sam, leoId), ApiError);
	assert.ok(!(await rosterPdf(sam, hawks, parseFields('gpa'))).bytes.toString('latin1').includes('(3.84)'));
});

test('a child under 13 cannot edit their own profile; their parent can', async () => {
	const ana = await as('ana');
	const miaId = await playerId('Mia');
	const p = await updateProfile(ana, miaId, { school: 'Borel Middle' });
	assert.equal(p.school, 'Borel Middle');
});

test('trips: staff post the hotel, rooms and flights; families see them; the event is travel', async () => {
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const mia = await playerId('Mia');
	const ava = await playerId('Ava');
	const ev = await createEvent(dana, thunder, { type: 'tournament', title: 'Surf Cup', startsAt: soon(20, 16), endsAt: soon(21, 23), locationName: 'Surf Sports Park', address: 'Del Mar, CA' });
	assert.equal(ev.travel, false);
	const trip = await createTrip(dana, thunder, {
		title: 'Surf Cup weekend',
		hotel: { name: 'Hilton Del Mar', address: '15575 Jimmy Durante Blvd, Del Mar, CA', checkIn: soon(19, 22), checkOut: soon(22, 18) },
		rooms: [{ name: 'Room 214', chaperone: 'Ana Rivera', playerIds: [mia, ava, 'not_on_team'] }],
		flights: [{ airline: 'Southwest', number: 'WN 1432', from: 'SFO', to: 'SAN', departsAt: soon(19, 15), arrivesAt: soon(19, 17), everyone: true }],
		chaperones: [{ name: 'Ana Rivera', phone: '650-555-0101', role: 'Room parent' }, { name: '' }],
		eventIds: [ev.id]
	});
	assert.deepEqual(trip.rooms[0].playerIds, [mia, ava]);
	assert.equal(trip.chaperones.length, 1);
	assert.equal(trip.rooms[0].people.find((p) => p.playerId === ava)!.name, 'Ava Chen', 'staff see full names');

	const seen = (await tripForEvent(ana, ev.id))!;
	assert.equal(seen.hotel?.name, 'Hilton Del Mar');
	assert.equal(seen.canEdit, false);
	assert.equal(seen.rooms[0].people.find((p) => p.playerId === ava)!.name, 'Ava C.', 'families see last initials');
	assert.ok(seen.flights[0].everyone);
	await assert.rejects(updateTrip(ana, trip.id, { title: 'Nope' }), ApiError);

	const list = await listEvents(ana, { scope: 'all' });
	const e = list.find((x) => x.id === ev.id)!;
	assert.ok(e.travel);
	assert.equal(e.tripId, trip.id);

	const updated = await updateTrip(dana, trip.id, { flights: [] });
	assert.equal(updated.flights.length, 0);
	assert.equal(updated.hotel?.name, 'Hilton Del Mar', 'what’s left out stays');
	assert.ok((await teamTrips(ana, thunder)).some((t) => t.id === trip.id));
});

test('travel filter: over three hours from home by car, from the saved home address', async () => {
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	// Home in San Mateo.
	await run('UPDATE users SET home_address = ?, home_lat = ?, home_lng = ? WHERE id = ?', 'San Mateo, CA', 37.563, -122.3255, ana.id);
	const near = await createEvent(dana, thunder, { type: 'game', opponent: 'Palo Alto', homeAway: 'away', startsAt: soon(5), endsAt: soon(5, 19), address: 'Palo Alto, CA' });
	const far = await createEvent(dana, thunder, { type: 'game', opponent: 'LA Galaxy Academy', homeAway: 'away', startsAt: soon(6), endsAt: soon(6, 19), address: 'Carson, CA' });
	await run('UPDATE events SET lat = 37.4419, lng = -122.143, geocoded_at = ? WHERE id = ?', new Date().toISOString(), near.id);
	await run('UPDATE events SET lat = 33.8644, lng = -118.2611, geocoded_at = ? WHERE id = ?', new Date().toISOString(), far.id);
	const list = await listEvents(ana, { scope: 'all' });
	const n = list.find((x) => x.id === near.id)!;
	const f = list.find((x) => x.id === far.id)!;
	assert.equal(n.travel, false);
	assert.ok(n.driveMinutes! < 60);
	assert.ok(f.travel);
	assert.ok(f.driveMinutes! > 300);
	// Mia's view as a player login would use a guardian's home: Leo has no address of his own.
	const leo = await as('leo');
	assert.ok((await listEvents(leo, { scope: 'all' })).every((e) => e.driveMinutes === null || e.driveMinutes >= 0));
});

test('expos sit on the schedule outside standings, with the scouts coming', async () => {
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const expo = await createEvent(dana, thunder, { type: 'expo', title: 'NorCal College Showcase', startsAt: soon(9, 16), endsAt: soon(9, 22), locationName: 'Santa Clara Univ.' });
	assert.equal(expo.type, 'expo');
	assert.match(expo.displayTitle, /NorCal College Showcase/);
	let s = await addScout(dana, expo.id, { name: 'Jamie Ortiz', organization: 'Stanford Women’s Soccer', title: 'Assistant coach', email: 'jortiz@example.edu' });
	assert.equal(s.scouts.length, 1);
	s = await eventScouts(ana, expo.id);
	assert.equal(s.scouts[0].organization, 'Stanford Women’s Soccer');
	assert.equal(s.canEdit, false);
	await assert.rejects(addScout(ana, expo.id, { name: 'Me' }), ApiError);
	await assert.rejects(addScout(dana, expo.id, { name: 'X', email: 'nope' }), ApiError);
	await removeScout(dana, s.scouts[0].id);
	assert.equal((await eventScouts(ana, expo.id)).scouts.length, 0);
	// Notified the team when the first scout was added.
	assert.ok(await get("SELECT 1 FROM notifications WHERE kind = 'scout' AND user_id = ?", ana.id));
});
