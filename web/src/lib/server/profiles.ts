/**
 * A player's private details: contact, school, graduation, GPA and photo.
 *
 * Hidden from everyone except the player, their guardians, and the staff
 * (coaches, managers, club owners and directors) of teams the player chose
 * to share with. Teammates and other families never see them.
 */
import { all, get, run, now, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, canManageRoster, isGuardian, playerRow, tierForAge } from './policy.ts';
import { mediaToken, checkMediaToken } from './media.ts';
import type { PlayerProfile, RosterProfile } from '../types.ts';

interface ProfileRow {
	player_id: string;
	email: string | null;
	phone: string | null;
	school: string | null;
	grad_date: string | null;
	gpa: number | null;
	photo: string | null;
	photo_at: string | null;
	instagram: string | null;
}

const profileRow = (playerId: string) => get<ProfileRow>('SELECT * FROM player_profiles WHERE player_id = ?', playerId);

/** Guardians of the household, or the player themself from 13. */
async function canEdit(user: SessionUser, playerId: string) {
	const p = await playerRow(playerId);
	if (!p) return false;
	if (user.playerId === playerId) return tierForAge(ageOn(p.birthdate)) !== 'child';
	return isGuardian(user) && user.householdId === p.household_id;
}

async function canSeeFamilySide(user: SessionUser, playerId: string) {
	const p = await playerRow(playerId);
	if (!p) return false;
	return user.playerId === playerId || (!!user.householdId && user.householdId === p.household_id);
}

/** Staff of a team this player shared with. */
async function sharedWithMe(user: SessionUser, playerId: string) {
	// Only while the player is still on that team.
	const teams = await all<{ team_id: string }>('SELECT s.team_id FROM profile_shares s JOIN roster r ON r.team_id = s.team_id AND r.player_id = s.player_id WHERE s.player_id = ?', playerId);
	for (const t of teams) if (await canManageRoster(user, t.team_id)) return true;
	return false;
}

export async function canViewProfile(user: SessionUser, playerId: string) {
	return (await canSeeFamilySide(user, playerId)) || (await sharedWithMe(user, playerId));
}

export function photoUrl(playerId: string, photoAt: string | null) {
	if (!photoAt) return null;
	return `/api/v1/photos/${playerId}?v=${encodeURIComponent(photoAt)}&t=${mediaToken(`photo:${playerId}`, 24 * 3600)}`;
}

export async function getProfile(user: SessionUser, playerId: string): Promise<PlayerProfile> {
	const p = await playerRow(playerId);
	if (!p || !(await canViewProfile(user, playerId))) throw notFound('Player not found');
	const row = await profileRow(playerId);
	const editable = await canEdit(user, playerId);
	const family = await canSeeFamilySide(user, playerId);
	const teams = family
		? await all<{ id: string; name: string; sport: string; color: string; shared: number; jersey: string | null }>(
				`SELECT t.id, t.name, t.sport, t.color, (s.team_id IS NOT NULL)::int shared, r.jersey FROM roster r JOIN teams t ON t.id = r.team_id
				 LEFT JOIN profile_shares s ON s.player_id = r.player_id AND s.team_id = t.id
				 WHERE r.player_id = ? AND t.archived = 0 ORDER BY t.name`,
				playerId
			)
		: [];
	return {
		playerId,
		firstName: p.first_name,
		lastName: p.last_name,
		email: row?.email ?? null,
		phone: row?.phone ?? null,
		school: row?.school ?? null,
		gradDate: row?.grad_date ?? null,
		gpa: row?.gpa == null ? null : Number(row.gpa),
		instagram: row?.instagram ?? null,
		photoUrl: photoUrl(playerId, row?.photo_at ?? null),
		canEdit: editable,
		teams: teams.map((t) => ({ id: t.id, name: t.name, sport: t.sport, color: t.color, shared: !!t.shared, jersey: t.jersey }))
	};
}

const text = (v: unknown, max: number, label: string) => {
	if (v === undefined) return undefined;
	if (v === null || v === '') return null;
	if (typeof v !== 'string' || v.trim().length > max) throw badRequest(`${label} must be text up to ${max} characters`);
	return v.trim();
};

/**
 * An Instagram handle as people paste it: "@name", "name", or a profile link. Stored without
 * the @; undefined leaves it alone, empty clears it.
 */
export function instagramHandle(v: unknown): string | null | undefined {
	if (v === undefined) return undefined;
	if (v === null) return null;
	if (typeof v !== 'string') throw badRequest('Instagram must be a username');
	let h = v.trim();
	if (!h) return null;
	const url = h.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)/i);
	if (url) h = url[1];
	h = h.replace(/^@/, '');
	if (!/^[A-Za-z0-9._]{1,30}$/.test(h)) throw badRequest('That doesn’t look like an Instagram username');
	return h;
}

export async function updateProfile(user: SessionUser, playerId: string, body: Record<string, unknown>) {
	if (!(await canEdit(user, playerId))) throw forbidden('Only the player or their parents can change this');
	const email = text(body.email, 200, 'Email');
	if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('That email doesn’t look right');
	const phone = text(body.phone, 40, 'Phone');
	const school = text(body.school, 120, 'School');
	const gradDate = text(body.gradDate, 10, 'Graduation date');
	const instagram = instagramHandle(body.instagram);
	if (gradDate && !/^\d{4}-\d{2}(-\d{2})?$/.test(gradDate)) throw badRequest('Graduation date must be YYYY-MM or YYYY-MM-DD');
	let gpa: number | null | undefined;
	if (body.gpa !== undefined) {
		gpa = body.gpa === null || body.gpa === '' ? null : Number(body.gpa);
		if (gpa !== null && (!Number.isFinite(gpa) || gpa < 0 || gpa > 5)) throw badRequest('GPA must be between 0 and 5');
		if (gpa !== null) gpa = Math.round(gpa * 100) / 100;
	}
	const ts = now();
	await run('INSERT INTO player_profiles (player_id, updated_at) VALUES (?, ?) ON CONFLICT (player_id) DO NOTHING', playerId, ts);
	const sets: string[] = [];
	const vals: (string | number | null)[] = [];
	for (const [col, v] of [['email', email], ['phone', phone], ['school', school], ['grad_date', gradDate], ['gpa', gpa], ['instagram', instagram]] as const) {
		if (v === undefined) continue;
		sets.push(`${col} = ?`);
		vals.push(v);
	}
	sets.push('updated_at = ?');
	vals.push(ts);
	await run(`UPDATE player_profiles SET ${sets.join(', ')} WHERE player_id = ?`, ...vals, playerId);
	if (Array.isArray(body.sharedTeamIds)) await setShares(user, playerId, body.sharedTeamIds);
	if (body.jerseys && typeof body.jerseys === 'object') await setJerseys(playerId, body.jerseys as Record<string, unknown>);
	return getProfile(user, playerId);
}

/** The player's number on each of their teams: { teamId: "7" | null }. Coaches can change it too, from the roster. */
async function setJerseys(playerId: string, jerseys: Record<string, unknown>) {
	for (const [teamId, v] of Object.entries(jerseys)) {
		if (v !== null && typeof v !== 'string' && typeof v !== 'number') throw badRequest('Jersey numbers must be text');
		const jersey = v === null ? '' : String(v).trim();
		if (jersey.length > 10) throw badRequest('Jersey numbers are at most 10 characters');
		await run('UPDATE roster SET jersey = ? WHERE team_id = ? AND player_id = ?', jersey || null, teamId, playerId);
	}
}

/** Which of the player's teams can see the details. Anything else is unshared. */
async function setShares(user: SessionUser, playerId: string, teamIds: unknown[]) {
	const onRoster = new Set((await all<{ team_id: string }>('SELECT team_id FROM roster WHERE player_id = ?', playerId)).map((r) => r.team_id));
	const want = [...new Set(teamIds.filter((t): t is string => typeof t === 'string' && onRoster.has(t)))];
	await run(`DELETE FROM profile_shares WHERE player_id = ?${want.length ? ` AND team_id NOT IN (${inList(want)})` : ''}`, playerId, ...want);
	for (const t of want) await run('INSERT INTO profile_shares (player_id, team_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', playerId, t, now());
}

const MAX_PHOTO = 400 * 1024;

/** A JPEG or PNG as a data URL or base64, already resized on the device (about 512px). null removes it. */
export async function setPhoto(user: SessionUser, playerId: string, photo: unknown) {
	if (!(await canEdit(user, playerId))) throw forbidden('Only the player or their parents can change this');
	const ts = now();
	await run('INSERT INTO player_profiles (player_id, updated_at) VALUES (?, ?) ON CONFLICT (player_id) DO NOTHING', playerId, ts);
	if (photo === null || photo === '') {
		await run('UPDATE player_profiles SET photo = NULL, photo_at = NULL, updated_at = ? WHERE player_id = ?', ts, playerId);
		return getProfile(user, playerId);
	}
	if (typeof photo !== 'string') throw badRequest('photo must be a base64 image');
	const b64 = photo.replace(/^data:image\/(jpeg|jpg|png);base64,/, '').replace(/\s/g, '');
	if (b64.length > MAX_PHOTO) throw badRequest('That photo is too large');
	const bytes = Buffer.from(b64, 'base64');
	const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
	const png = bytes[0] === 0x89 && bytes[1] === 0x50;
	if (!jpeg && !png) throw badRequest('The photo must be a JPEG or PNG');
	await run('UPDATE player_profiles SET photo = ?, photo_at = ?, updated_at = ? WHERE player_id = ?', bytes.toString('base64'), ts, ts, playerId);
	return getProfile(user, playerId);
}

/** The photo bytes, for a URL from photoUrl(). */
export async function photoBytes(playerId: string, token: string | null) {
	if (!checkMediaToken(`photo:${playerId}`, token)) return null;
	const row = await get<{ photo: string | null }>('SELECT photo FROM player_profiles WHERE player_id = ?', playerId);
	if (!row?.photo) return null;
	const bytes = Buffer.from(row.photo, 'base64');
	return { bytes, type: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' };
}

/** The roster with each player's private details, for staff. Players who haven't shared show only roster info. */
export async function rosterProfiles(user: SessionUser, teamId: string): Promise<RosterProfile[]> {
	if (!(await canManageRoster(user, teamId))) throw forbidden('Only the team’s coaches and managers can see player details');
	const rows = await all<ProfileRow & { id: string; first_name: string; last_name: string; birthdate: string; jersey: string | null; position: string | null; shared: number }>(
		`SELECT p.id, p.first_name, p.last_name, p.birthdate, r.jersey, r.position, (s.team_id IS NOT NULL)::int shared,
		   pp.email, pp.phone, pp.school, pp.grad_date, pp.gpa, pp.photo_at
		 FROM roster r JOIN players p ON p.id = r.player_id
		 LEFT JOIN profile_shares s ON s.player_id = p.id AND s.team_id = r.team_id
		 LEFT JOIN player_profiles pp ON pp.player_id = p.id
		 WHERE r.team_id = ?
		 ORDER BY NULLIF(regexp_replace(COALESCE(r.jersey, ''), '\\D', '', 'g'), '')::int NULLS LAST, p.first_name`,
		teamId
	);
	return rows.map((r) => {
		const shared = !!r.shared;
		return {
			playerId: r.id,
			firstName: r.first_name,
			lastName: r.last_name,
			jersey: r.jersey,
			position: r.position,
			birthdate: r.birthdate,
			shared,
			email: shared ? r.email : null,
			phone: shared ? r.phone : null,
			school: shared ? r.school : null,
			gradDate: shared ? r.grad_date : null,
			gpa: shared && r.gpa != null ? Number(r.gpa) : null,
			photoUrl: shared ? photoUrl(r.id, r.photo_at) : null
		};
	});
}

/** For the PDF: the stored photo bytes of a shared player. */
export async function sharedPhoto(teamId: string, playerId: string) {
	const row = await get<{ photo: string | null }>(
		`SELECT pp.photo FROM player_profiles pp JOIN profile_shares s ON s.player_id = pp.player_id AND s.team_id = ? WHERE pp.player_id = ?`,
		teamId,
		playerId
	);
	return row?.photo ? Buffer.from(row.photo, 'base64') : null;
}
