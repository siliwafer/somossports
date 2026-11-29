import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { seed } from '../scripts/seed.ts';
import { get, run, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { createForm, getForm, submitForm, updateForm, formStatus, formTodos } from '../src/lib/server/forms.ts';
import { signedCopy, signatureCheck } from '../src/lib/server/formpdf.ts';
import { verifyChain, verifyCode, canonical } from '../src/lib/server/seal.ts';
import { readResponse, timestampRequest } from '../src/lib/server/tsa.ts';
import { fromEditor, parseDoc, questions, toEditor } from '../src/lib/formdoc.ts';

process.env.NODE_ENV = 'test';
const as = async (who: string) => (await loadUser((await findUserByEmail(`${who}@demo.somossports.com`))!.id))!;
const teamId = async (name: string) => (await get<{ id: string }>('SELECT id FROM teams WHERE name = ?', name))!.id;
const mia = async () => (await get<{ id: string }>("SELECT id FROM players WHERE first_name = 'Mia' AND last_name = 'Rivera'"))!.id;

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('the document format: fields in the text, the rest asked after', () => {
	const fields = [
		{ id: 'q1', label: 'Emergency phone', type: 'text' as const, required: true },
		{ id: 'q2', label: 'Photo release', type: 'checkbox' as const, required: false }
	];
	const doc = parseDoc('# Consent\n\nI, {{signer}}, can be reached at {{q1}}.\nSecond line {{nope}}.\n\n- one {{player}}', fields);
	assert.deepEqual(doc.map((b) => b.kind), ['h', 'p', 'li']);
	assert.deepEqual(doc[1].parts, [{ text: 'I, ' }, { field: 'signer' }, { text: ', can be reached at ' }, { field: 'q1' }, { text: '. Second line {{nope}}.' }]);
	assert.deepEqual(questions(doc && 'I {{q1}}', fields).map((f) => f.id), ['q2']);
	const edited = toEditor('Call {{q1}} for {{player}}', fields);
	assert.equal(edited, 'Call [[Emergency phone]] for [[Player name]]');
	const back = fromEditor(`${edited} or [[Doctor name]] [[emergency PHONE]]`, fields);
	assert.equal(back.body, 'Call {{q1}} for {{player}} or {{q3}} {{q1}}');
	assert.equal(back.fields[2].label, 'Doctor name', 'an unknown [[label]] becomes a new field');
});

test('signing seals a record; signing again keeps the old one', async () => {
	const dana = await as('coach.dana');
	const ana = await as('ana');
	const thunder = await teamId('Bayside Thunder U12G');
	const player = await mia();
	const form = await createForm(dana, { teamId: thunder }, { kind: 'custom', title: 'Trip consent', body: 'I, {{signer}}, let {{player}} travel with {{team}}. Call {{q1}} in an emergency.', fields: [{ id: 'q1', label: 'Emergency phone', type: 'text', required: true }, { id: 'q2', label: 'Photos are OK', type: 'checkbox', required: true }] });
	assert.equal(form.editable, true);
	const edited = await updateForm(dana, form.id, { title: 'Trip consent form' });
	assert.equal(edited.version, 2);
	await assert.rejects(submitForm(ana, form.id, { playerId: player, signedName: 'Ana Rivera', answers: { q1: '555-0100' }, consent: true }), /Check “Photos are OK”/);
	await assert.rejects(submitForm(ana, form.id, { playerId: player, signedName: 'Ana Rivera', answers: { q1: '555-0100', q2: true }, consent: false }), /agree to sign electronically/);
	const first = await submitForm(ana, form.id, { playerId: player, signedName: 'Ana Rivera', answers: { q1: '555-0100', q2: true }, consent: true, today: '2026-11-29' }, { ip: '203.0.113.9', userAgent: 'SomosSports/2.0 iOS' });
	assert.ok((await formTodos(ana)).every((t) => t.form.id !== form.id), 'no longer to do');
	await assert.rejects(updateForm(dana, form.id, { body: 'changed' }), /already signed/);
	assert.equal((await getForm(dana, form.id)).editable, false);

	const r = (await get<{ sealed: string; record_hash: string; seq: number }>('SELECT sealed, record_hash, seq FROM form_responses WHERE id = ?', first.responseId))!;
	const sealed = JSON.parse(r.sealed);
	assert.equal(sealed.form.version, 2);
	assert.equal(sealed.auto.team, 'Bayside Thunder U12G');
	assert.equal(sealed.auto.date, '2026-11-29');
	assert.equal(sealed.ip, '203.0.113.9');
	assert.ok(sealed.consent.startsWith('I agree to sign electronically'));
	assert.equal(canonical(sealed), r.sealed, 'stored canonically');

	const second = await submitForm(ana, form.id, { playerId: player, signedName: 'Ana M. Rivera', answers: { q1: '555-0199', q2: true }, consent: true });
	const rows = await get<{ n: number; cur: number }>('SELECT COUNT(*)::int n, COUNT(*) FILTER (WHERE superseded_at IS NULL)::int cur FROM form_responses WHERE form_id = ?', form.id);
	assert.deepEqual({ n: rows!.n, cur: rows!.cur }, { n: 2, cur: 1 }, 'the first signature is kept');
	const status = await formStatus(dana, form.id);
	assert.equal(status.players.find((p) => p.playerId === player)!.response!.signedName, 'Ana M. Rivera');
	assert.equal((await getForm(ana, form.id)).signed![0].responseId, second.responseId);

	// Old clients that don't send consent still sign; the record says it wasn't asked.
	const legacy = await createForm(dana, { teamId: thunder }, { kind: 'waiver', title: 'Old app waiver' });
	const l = await submitForm(ana, legacy.id, { playerId: player, signedName: 'Ana Rivera', answers: {} });
	assert.equal(JSON.parse((await get<{ sealed: string }>('SELECT sealed FROM form_responses WHERE id = ?', l.responseId))!.sealed).consent, null);

	assert.deepEqual(await verifyChain(), { records: Number((await get<{ n: number }>('SELECT COUNT(*)::int n FROM form_responses WHERE seq IS NOT NULL'))!.n), ok: true, problems: [] });

	// The PDF: family and staff get it, others don't.
	const pdf = await signedCopy(ana, second.responseId, 'https://somossports.test');
	assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
	const text = pdf.bytes.toString('latin1');
	assert.match(text, /Ana M\. Rivera/);
	assert.match(text, /555-0199/);
	assert.match(text, /Signing certificate/);
	if (process.env.WRITE_PDF) writeFileSync(process.env.WRITE_PDF, pdf.bytes);
	await signedCopy(dana, second.responseId, 'https://x.test');
	await assert.rejects(signedCopy(await as('coach.sam'), second.responseId, 'https://x.test'));

	// The public check: needs the code, shows no personal details.
	const hash = (await get<{ record_hash: string }>('SELECT record_hash FROM form_responses WHERE id = ?', second.responseId))!.record_hash;
	await assert.rejects(signatureCheck(second.responseId, 'deadbeefdeadbeef'), /No signed form/);
	const ok = await signatureCheck(second.responseId, verifyCode(hash));
	assert.equal(ok.intact, true);
	assert.ok(!JSON.stringify(ok).includes('Rivera'), 'no names on the public check');

	// Tampering shows: change an answer inside the sealed record.
	await run('UPDATE form_responses SET sealed = REPLACE(sealed, ?, ?) WHERE id = ?', '555-0100', '555-0666', first.responseId);
	const after = await verifyChain();
	assert.equal(after.ok, false);
	assert.match(after.problems.join(' '), /was changed/);
	await run('UPDATE form_responses SET sealed = REPLACE(sealed, ?, ?) WHERE id = ?', '555-0666', '555-0100', first.responseId);
	assert.equal((await verifyChain()).ok, true);
});

test('timestamps from public authorities verify against the hash they cover', () => {
	const hash = 'b93cef18869320c2a198e955fca4d922ec19f23b07f0336f58519b02e1eb78fd';
	for (const name of ['digicert', 'sectigo', 'freetsa']) {
		const ts = readResponse(readFileSync(new URL(`./fixtures/tsa-${name}.tsr`, import.meta.url)), hash, 'cdca93644e76c3cb');
		assert.equal(ts.time.slice(0, 10), '2026-11-29', name);
		assert.ok(ts.authority.length > 3);
	}
	assert.throws(() => readResponse(readFileSync(new URL('./fixtures/tsa-digicert.tsr', import.meta.url)), hash.replace('b9', 'b8'), 'cdca93644e76c3cb'), /different hash/);
	assert.throws(() => readResponse(readFileSync(new URL('./fixtures/tsa-digicert.tsr', import.meta.url)), hash, '01'), /nonce/);
	const req = timestampRequest(hash, Buffer.from('cdca93644e76c3cb', 'hex'));
	assert.ok(req.includes(Buffer.from(hash, 'hex')));
});
