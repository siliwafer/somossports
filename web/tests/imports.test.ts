import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { seed } from '../scripts/seed.ts';
import { get, all, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { outbox } from '../src/lib/server/email.ts';
import { ApiError } from '../src/lib/server/errors.ts';
import {
	importScopes, createImport, addFile, addTyped, saveProposal, applyFile, submitImport, getImport, listImports,
	opsImports, opsSetResult, opsSetStatus, postMessage, importFileBytes
} from '../src/lib/server/imports.ts';
import { normDate, normTime, parseDelimited, rosterFromTable, scheduleFromIcs, scheduleFromTable, zonedToUtc } from '../src/lib/server/importparse.ts';
import { aiInput, aiSpend, AI_TEXT_MAX } from '../src/lib/server/importai.ts';

process.env.NODE_ENV = 'test';
delete process.env.ANTHROPIC_API_KEY;
const ORIGIN = 'https://app.example';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('dates, times and time zones read the way people write them', () => {
	assert.equal(normDate('3/14/2015'), '2015-03-14');
	assert.equal(normDate('2015-03-14'), '2015-03-14');
	assert.equal(normDate('March 14, 2015'), '2015-03-14');
	assert.equal(normDate('Sat, Mar 14', 2026), '2026-03-14');
	assert.equal(normDate('2/30/2015'), null);
	assert.equal(normTime('6:30 PM'), '18:30');
	assert.equal(normTime('12am'), '00:00');
	assert.equal(normTime('18:05'), '18:05');
	assert.equal(zonedToUtc('2026-07-04', '18:30', 'America/Los_Angeles'), '2026-07-05T01:30:00.000Z');
	assert.equal(zonedToUtc('2026-01-04', '18:30', 'America/Los_Angeles'), '2026-01-05T02:30:00.000Z');
});

test('spreadsheets become rosters or schedules from their headings', () => {
	const roster = rosterFromTable(parseDelimited('Team roster\nPlayer Name,DOB,Jersey #,Parent Email\n"Lopez, Ava",4/2/2014,7,ANA@EXAMPLE.COM\nMax Chen,2014-09-01,12,\n'));
	assert.deepEqual(roster?.map((r) => [r.firstName, r.lastName, r.birthdate, r.jersey, r.guardianEmail]), [
		['Ava', 'Lopez', '2014-04-02', '7', 'ana@example.com'],
		['Max', 'Chen', '2014-09-01', '12', null]
	]);
	const games = scheduleFromTable(parseDelimited('Date\tTime\tOpponent\tLocation\n9/6/2026\t9:00 AM\t@ Eagles\tCentral Park\n9/13/2026\t10:30\tvs Hawks\tHome field'));
	assert.deepEqual(games?.map((g) => [g.type, g.date, g.start, g.opponent, g.homeAway]), [
		['game', '2026-09-06', '09:00', 'Eagles', 'away'],
		['game', '2026-09-13', '10:30', 'Hawks', 'home']
	]);
	assert.equal(rosterFromTable(parseDelimited('Item,Cost\nBalls,40')), null);
	const ics = scheduleFromIcs('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20260912T163000Z\nDTEND:20260912T180000Z\nSUMMARY:Game vs Tigers\nLOCATION:Field 2\nEND:VEVENT\nEND:VCALENDAR', 'America/Los_Angeles');
	assert.deepEqual(ics?.map((e) => [e.type, e.date, e.start, e.end, e.opponent, e.locationName]), [['game', '2026-09-12', '09:30', '11:00', 'Tigers', 'Field 2']]);
});

test('Claude only gets small, simple files, and nothing runs without a key', async () => {
	assert.ok('reason' in aiInput(Buffer.alloc(0), 'notes.txt', 'text/plain', 'x'.repeat(AI_TEXT_MAX + 1)));
	assert.ok('reason' in aiInput(Buffer.alloc(5 * 1024 * 1024), 'scan.pdf', 'application/pdf', null));
	assert.ok('reason' in aiInput(Buffer.alloc(10), 'video.mov', 'video/quicktime', null));
	assert.ok('blocks' in aiInput(Buffer.alloc(10), 'roster.png', 'image/png', null));
	assert.equal((await aiSpend()).month, 0);
});

test('only people who run a team, club or organization can import for it', async () => {
	const dana = await as('coach.dana');
	const scopes = await importScopes(dana);
	assert.ok(scopes.some((s) => s.kind === 'team'));
	const ana = await as('ana');
	await assert.rejects(createImport(ana, { scopeKind: 'team', scopeId: await teamId('Bayside Thunder U12G') }), ApiError);
});

test('a roster spreadsheet is read at once, then applied: families, kids, roster and login emails', async () => {
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const imp = await createImport(dana, { scopeKind: 'team', scopeId: thunder, title: 'From our old app' });
	const csv = 'First Name,Last Name,Birthdate,Jersey,Parent Name,Parent Email\nZoe,Imported,2014-05-01,21,Pat Imported,pat.imported@example.com\nZack,Imported,2016-02-02,22,Pat Imported,pat.imported@example.com\nNell,Noemail,2014-06-06,23,,\nNo,Birthday,,24,,';
	let p = await addFile(dana, imp.id, { name: 'players.csv', type: 'text/csv', data: b64(csv) }, { wait: true });
	const f = p.files[0];
	assert.equal(f.status, 'ready');
	assert.equal(f.proposal?.kind, 'roster');
	const url = new URL(f.url!, ORIGIN);
	assert.equal((await importFileBytes(f.id, url.searchParams.get('t')))?.bytes.toString(), csv);

	// A missing birthdate has to be fixed first.
	await assert.rejects(applyFile(dana, f.id, {}, ORIGIN), /birthdate/);
	const rows = f.proposal!.kind === 'roster' ? f.proposal!.rows.filter((r) => r.birthdate) : [];
	const before = outbox.length;
	p = await applyFile(dana, f.id, { proposal: { kind: 'roster', rows } }, ORIGIN);
	const done = p.files[0];
	assert.equal(done.status, 'applied');
	assert.match(done.appliedSummary!, /Added 3 players/);
	const zoe = await get<{ household_id: string }>("SELECT p.household_id FROM players p JOIN roster r ON r.player_id = p.id AND r.team_id = ? WHERE p.first_name = 'Zoe'", thunder);
	const zack = await get<{ household_id: string }>("SELECT household_id FROM players WHERE first_name = 'Zack'");
	assert.equal(zoe!.household_id, zack!.household_id, 'siblings share a household');
	const mail = outbox.slice(before).find((m) => m.to === 'pat.imported@example.com')!;
	assert.match(mail.text, /\/link\/[A-Z0-9-]+/);
	await assert.rejects(applyFile(dana, f.id, {}, ORIGIN), /already applied/);
	assert.ok((await listImports(dana)).some((x) => x.id === imp.id));
});

test('an Excel schedule and a calendar file land on the schedule, and the team hears once', async () => {
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const imp = await createImport(dana, { scopeKind: 'team', scopeId: thunder });
	const wb = new ExcelJS.Workbook();
	const ws = wb.addWorksheet('Fall');
	ws.addRow(['Date', 'Start Time', 'Opponent', 'Field']);
	ws.addRow([new Date(Date.UTC(2027, 8, 4)), '9:00 AM', 'Imported Owls', 'North Field']);
	ws.addRow([new Date(Date.UTC(2027, 8, 11)), '10:00 AM', '@ Imported Foxes', 'Fox Park']);
	const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
	let p = await addFile(dana, imp.id, { name: 'fall-games.xlsx', data: b64(xlsx) }, { wait: true });
	assert.equal(p.files[0].proposal?.kind, 'schedule');
	const ana = await as('ana');
	const notesBefore = (await all("SELECT 1 FROM notifications WHERE user_id = ? AND kind = 'event_created'", ana.id)).length;
	p = await applyFile(dana, p.files[0].id, {}, ORIGIN);
	assert.match(p.files[0].appliedSummary!, /Added 2 events/);
	const ev = await get<{ starts_at: string; home_away: string }>("SELECT starts_at, home_away FROM events WHERE opponent = 'Imported Foxes'");
	assert.equal(ev!.home_away, 'away');
	assert.equal(new Date(ev!.starts_at).toISOString(), '2027-09-11T17:00:00.000Z', '10 AM Pacific');
	const notesAfter = (await all("SELECT 1 FROM notifications WHERE user_id = ? AND kind = 'event_created'", ana.id)).length;
	assert.equal(notesAfter - notesBefore, 1, 'one notice for the whole import');

	// The same games again are skipped.
	p = await addFile(dana, imp.id, { name: 'fall-games-again.xlsx', data: b64(xlsx) }, { wait: true });
	p = await applyFile(dana, p.files[1].id, {}, ORIGIN);
	assert.match(p.files[1].appliedSummary!, /Added 0 events.*2 were already/);
});

test('a form typed in becomes a team form; files we can’t read go to staff, who post back a result', async () => {
	const dana = await as('coach.dana');
	const thunder = await teamId('Bayside Thunder U12G');
	const imp = await createImport(dana, { scopeKind: 'team', scopeId: thunder });
	let p = await addTyped(dana, imp.id, 'form');
	const typed = p.files[0];
	await saveProposal(dana, typed.id, { proposal: { kind: 'form', form: { title: 'Concussion acknowledgement', body: 'I understand the signs of a concussion.', fields: [{ label: 'Doctor name', type: 'text', required: false }] } } });
	p = await applyFile(dana, typed.id, {}, ORIGIN);
	assert.ok(await get("SELECT 1 FROM forms WHERE team_id = ? AND title = 'Concussion acknowledgement'", thunder));

	p = await addFile(dana, imp.id, { name: 'old-app-export.zip', type: 'application/zip', data: b64('PK fake') }, { wait: true });
	const zip = p.files.find((f) => f.name === 'old-app-export.zip')!;
	assert.equal(zip.status, 'received');
	p = await submitImport(dana, imp.id, { note: 'Everything from TeamSnap' }, ORIGIN);
	assert.equal(p.status, 'submitted');
	assert.equal(p.files.find((f) => f.id === zip.id)!.status, 'queued');

	await assert.rejects(opsImports(dana), ApiError, 'not staff');
	process.env.OPS_EMAILS = 'ops@demo.somossports.com, coach.sam@demo.somossports.com';
	const sam = await as('coach.sam');
	assert.ok((await opsImports(sam)).some((x) => x.id === imp.id && x.waiting === 1));
	await assert.rejects(opsSetResult(sam, zip.id, { proposal: '{"kind":"roster","rows":[{"firstName":"A"}]}' }), /doesn’t look right/);
	const result = { kind: 'schedule', events: [{ type: 'practice', title: null, opponent: null, homeAway: null, date: '2027-10-05', start: '17:30', end: null, locationName: 'Gym', address: null, notes: null }] };
	await opsSetResult(sam, zip.id, { proposal: JSON.stringify(result) });
	p = await getImport(dana, imp.id);
	assert.equal(p.files.find((f) => f.id === zip.id)!.status, 'ready');
	assert.equal(p.status, 'in_progress');
	await postMessage(sam, imp.id, { body: 'Your practices are ready to apply.' });
	await opsSetStatus(sam, imp.id, { status: 'done' });
	p = await getImport(dana, imp.id);
	assert.equal(p.messages.at(-1)!.staff, true);
	const n = await get<{ path: string }>("SELECT path FROM notifications WHERE user_id = ? AND kind = 'import_update' ORDER BY created_at DESC LIMIT 1", dana.id);
	assert.equal(n!.path, `/import/${imp.id}`);
	// Staff can apply it for the coach.
	p = (await applyFile(sam, zip.id, {}, ORIGIN)) as typeof p;
	assert.match(p.files.find((f) => f.id === zip.id)!.appliedSummary!, /Added 1 events/);
	delete process.env.OPS_EMAILS;
});

test('a team keeps its own time zone: imported times land in it, and coaches can change it', async () => {
	const { createTeam, updateTeam } = await import('../src/lib/server/teams.ts');
	const dana = await as('coach.dana');
	const team = await createTeam(dana, { name: 'Brooklyn Bolts', sport: 'soccer', season: 'Fall 2026', timezone: 'America/New_York' });
	assert.equal(team.timezone, 'America/New_York');
	const imp = await createImport(dana, { scopeKind: 'team', scopeId: team.id, title: 'Schedule' });
	const p = await addTyped(dana, imp.id, 'schedule');
	const f = p.files.at(-1)!;
	await applyFile(dana, f.id, { teamId: team.id, proposal: { kind: 'schedule', events: [{ type: 'game', date: '2026-10-03', start: '09:00', end: null, title: null, opponent: 'Eagles', homeAway: 'home', locationName: null, address: null, notes: null }] } }, ORIGIN);
	const e = (await get<{ starts_at: string }>('SELECT starts_at FROM events WHERE team_id = ?', team.id))!;
	assert.equal(new Date(e.starts_at).toISOString(), '2026-10-03T13:00:00.000Z', '9:00 AM in New York, not Pacific');
	await assert.rejects(updateTeam(dana, team.id, { timezone: 'Mars/Olympus' }), /time zone/);
	assert.equal((await updateTeam(dana, team.id, { timezone: 'America/Chicago' })).timezone, 'America/Chicago');
	// No zone given (an older app): still Pacific, as before.
	assert.equal((await createTeam(dana, { name: 'Old App Team', sport: 'soccer', season: 'Fall 2026' })).timezone, 'America/Los_Angeles');
});
