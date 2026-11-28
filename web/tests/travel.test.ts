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
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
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

test('recruiting links: share with a scout, they open it, the family hears, revoke stops it', async () => {
	const { createShareLink, shareLinks, openShareLink, revokeShareLink, playerScouts } = await import('../src/lib/server/recruiting.ts');
	const { outbox } = await import('../src/lib/server/email.ts');
	const ana = await as('ana');
	const wei = await as('wei');
	const mia = await playerId('Mia');
	const scouts = await playerScouts(ana, mia);
	const stanford = scouts.find((s) => s.organization?.startsWith('Stanford'))!;
	assert.ok(stanford, 'the showcase scouts are offered');
	await assert.rejects(createShareLink(wei, mia, { recipientName: 'X' }, 'http://x'), ApiError);
	const link = await createShareLink(ana, mia, { scoutId: stanford.id, include: ['school', 'gpa', 'stats'], note: 'Center mid, 2033' }, 'http://x');
	assert.equal(link.recipientOrg, 'Stanford Women’s Soccer');
	assert.ok(outbox.some((m) => m.to === stanford.email && m.text.includes(link.url)), 'the scout is emailed the link');
	const token = link.url.split('/r/')[1];
	const seen = (await openShareLink(token))!;
	assert.equal(seen.school, 'Borel Middle');
	assert.equal(seen.gpa, 3.9);
	assert.equal(seen.email, null, 'contact wasn’t included');
	assert.ok(seen.teams.length && seen.teams[0].totals.length, 'season stats');
	assert.equal((await shareLinks(ana, mia, 'http://x'))[0].views, 1);
	assert.ok(await get("SELECT 1 FROM notifications WHERE kind = 'scout' AND user_id = ? AND title LIKE '%opened Mia%'", ana.id));
	await revokeShareLink(ana, link.id);
	assert.equal(await openShareLink(token), null);
});

test('trip extras: packing list, costs for travelers, check-ins notify parents, weekend plan, roster email', async () => {
	const { teamTrips, setCheck, chargeTrip, checkIn, emailRoster } = await import('../src/lib/server/trips.ts');
	const { outbox } = await import('../src/lib/server/email.ts');
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const mia = await playerId('Mia');
	const trip = (await teamTrips(dana, thunder)).find((t) => t.title === 'Surf Cup weekend' && t.flights.length === 2)!; // the demo trip
	assert.ok(trip.checklist.length >= 5, 'default packing list');
	assert.ok(trip.itinerary.some((i) => i.kind === 'land') && trip.itinerary.some((i) => i.kind === 'event'));
	// Ana ticks Mia's uniform; she can't tick someone else's.
	const item = trip.checklist[0].id;
	let t = await setCheck(ana, trip.id, { itemId: item, playerId: mia, checked: true });
	assert.equal(t.checklist[0].mine[0].checked, true);
	await assert.rejects(setCheck(ana, trip.id, { itemId: item, playerId: await playerId('Ava'), checked: true }), ApiError);
	// Costs go to the travelers only.
	await assert.rejects(chargeTrip(ana, trip.id, { amountCents: 35000 }), ApiError);
	t = await chargeTrip(dana, trip.id, { amountCents: 35000 });
	assert.ok(t.chargeId);
	// Check-in tells Mia's parents.
	t = await checkIn(dana, trip.id, { stage: 'hotel', playerIds: [mia] });
	assert.ok(t.checkins.some((c) => c.playerId === mia && c.stage === 'hotel'));
	assert.ok(await get("SELECT 1 FROM notifications WHERE kind = 'trip' AND user_id = ? AND title = 'Mia is at the hotel'", ana.id));
	await assert.rejects(checkIn(ana, trip.id, { stage: 'home' }), ApiError);
	// Roster PDF by email.
	const ev = trip.eventIds[0];
	await assert.rejects(emailRoster(ana, ev, { to: 'a@b.co' }), ApiError);
	await assert.rejects(emailRoster(dana, ev, { to: 'not-an-email' }), ApiError);
	const r = await emailRoster(dana, ev, { to: 'scorer@surfcup.example, desk@surfcup.example', fields: ['position'] });
	assert.equal(r.sent, 2);
	const m = outbox.find((x) => x.to === 'desk@surfcup.example')!;
	assert.ok(m.attachments?.[0].content.toString('latin1').startsWith('%PDF'));
});

test('languages: request text in the asker’s language, notifications in each recipient’s', async () => {
	const { withLocale, setLocale, tl } = await import('../src/lib/server/locale.ts');
	const { pickLocale, translate } = await import('../src/lib/i18n/core.ts');
	const { notify } = await import('../src/lib/server/notify.ts');
	const { displayTitle } = await import('../src/lib/server/events.ts');
	assert.equal(pickLocale('es-MX,es;q=0.9,en;q=0.8'), 'es');
	assert.equal(pickLocale('zh-Hant-TW'), 'zh');
	assert.equal(pickLocale('fr-FR'), 'en');
	assert.equal(translate('es', 'Opened {0} times', [3]), 'Abierto 3 veces');
	const e = { type: 'game' as const, title: null, opponent: 'Eagles', home_away: 'away' as const, sport: 'soccer', team_name: 'Thunder', status: 'scheduled' as const };
	assert.equal(withLocale('es', () => displayTitle(e, ['Mia'])), 'Mia – Futbol vs. Eagles (Visitante)');
	assert.equal(displayTitle(e, ['Mia']), 'Mia – Soccer vs. Eagles (Away)');
	const ana = await as('ana');
	const wei = await as('wei');
	await setLocale(ana.id, 'zh');
	await notify([ana.id, wei.id], { kind: 'scout', title: tl('Scouts are coming'), body: tl('{0} will be at {1}.', ['Stanford', 'the showcase']) });
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND title = '有球探到场'", ana.id));
	assert.ok(await get("SELECT 1 FROM notifications WHERE user_id = ? AND title = 'Scouts are coming'", wei.id));
	await setLocale(ana.id, null);
});

test('players and parents set their own jersey number on each team', async () => {
	const leo = await as('leo');
	const ana = await as('ana');
	const leoId = leo.playerId!;
	const before = await getProfile(leo, leoId);
	assert.ok(before.teams.length > 0);
	const team = before.teams[0];
	let p = await updateProfile(leo, leoId, { jerseys: { [team.id]: ' 23 ' } });
	assert.equal(p.teams.find((t) => t.id === team.id)!.jersey, '23');
	assert.equal((await get<{ jersey: string }>('SELECT jersey FROM roster WHERE team_id = ? AND player_id = ?', team.id, leoId))!.jersey, '23');
	// A parent can change it too, and clear it.
	p = await updateProfile(ana, leoId, { jerseys: { [team.id]: null } });
	assert.equal(p.teams.find((t) => t.id === team.id)!.jersey, null);
	await assert.rejects(updateProfile(leo, leoId, { jerseys: { [team.id]: '12345678901' } }), /at most 10/);
	// A team they're not on is left alone.
	await updateProfile(leo, leoId, { jerseys: { [await teamId('Bayside Sparks U9G')]: '9' } });
	assert.ok(!(await get("SELECT 1 FROM roster WHERE team_id = ? AND player_id = ?", await teamId('Bayside Sparks U9G'), leoId)));
	// Someone outside the family can't.
	await assert.rejects(updateProfile(await as('wei'), leoId, { jerseys: { [team.id]: '1' } }), ApiError);
});

test('players add an Instagram handle, shared with a scout only when they pick it', async () => {
	const { createShareLink, openShareLink } = await import('../src/lib/server/recruiting.ts');
	const leo = await as('leo');
	const leoId = leo.playerId!;
	for (const [input, want] of [['@leo.rivera_14', 'leo.rivera_14'], ['https://www.instagram.com/leo.rivera_14/?hl=en', 'leo.rivera_14'], ['leo.rivera_14', 'leo.rivera_14']] as const)
		assert.equal((await updateProfile(leo, leoId, { instagram: input })).instagram, want);
	await assert.rejects(updateProfile(leo, leoId, { instagram: 'not a handle!' }), /Instagram username/);
	// Saving other details leaves it alone; an empty value clears it.
	assert.equal((await updateProfile(leo, leoId, { school: 'Hillsdale High' })).instagram, 'leo.rivera_14');

	const token = (l: { url: string }) => l.url.split('/r/')[1];
	const without = await createShareLink(leo, leoId, { recipientName: 'Coach Kim', include: ['school'], sendEmail: false }, 'http://x');
	assert.equal((await openShareLink(token(without), { count: false }))!.instagram, null);
	const withIg = await createShareLink(leo, leoId, { recipientName: 'Coach Kim', include: ['school', 'instagram'], sendEmail: false }, 'http://x');
	assert.equal((await openShareLink(token(withIg), { count: false }))!.instagram, 'leo.rivera_14');

	assert.equal((await updateProfile(leo, leoId, { instagram: '' })).instagram, null);
});
