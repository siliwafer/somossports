/**
 * Reminders for what's waiting under "Needs you": once a day, at 5 pm in the person's
 * own time zone, one note listing what has been waiting since yesterday. It's a push when
 * they have the app; otherwise (no phone signed in) it comes by email. Each item is
 * reminded at most 3 times, every other day, and stops as soon as it's answered.
 * The "Reminders" setting turns it off.
 */
import { all, get, run } from './db.ts';
import { loadUser } from './auth.ts';
import { needsAnswer } from './roles.ts';
import { notify } from './notify.ts';
import { sendEmail, needsReminderEmail } from './email.ts';
import { localeOf, tl, withLocale } from './locale.ts';
import { publicBase } from './ticketmail.ts';

const SEND_HOUR = 17;
const WAITING_MS = 20 * 3600_000; // waiting since yesterday
const EVERY_MS = 44 * 3600_000; // every other day
const MAX_SENDS = 3;

/** The hour on the clock in a time zone. */
function localHour(zone: string, at: number) {
	try {
		return Number(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(new Date(at)));
	} catch {
		return -1;
	}
}

/** Hourly: whoever it's 5 pm for gets their reminder. `force` skips the clock check (tests). */
export async function sendNeedsReminders(opts: { at?: number; force?: boolean; userIds?: string[] } = {}) {
	const at = opts.at ?? Date.now();
	const users = await all<{ id: string; zone: string }>(
		`SELECT u.id, COALESCE(
		   (SELECT t.timezone FROM team_staff s JOIN teams t ON t.id = s.team_id WHERE s.user_id = u.id AND t.archived = 0 LIMIT 1),
		   (SELECT t.timezone FROM players p JOIN roster r ON r.player_id = p.id JOIN teams t ON t.id = r.team_id WHERE (p.household_id = u.household_id OR p.id = u.player_id) AND t.archived = 0 LIMIT 1),
		   'America/Los_Angeles') zone
		 FROM users u WHERE u.notify_reminders = 1 AND u.banned_at IS NULL`
	);
	let sent = 0;
	for (const u of users) {
		if (opts.userIds && !opts.userIds.includes(u.id)) continue;
		if (!opts.force && localHour(u.zone, at) !== SEND_HOUR) continue;
		if (await remindUser(u.id, at).catch((err) => (console.error('[needs]', u.id, err), false))) sent++;
	}
	return sent;
}

async function remindUser(userId: string, at: number): Promise<boolean> {
	const user = await loadUser(userId);
	if (!user) return false;
	const { needs } = await needsAnswer(user);
	const ts = new Date(at).toISOString();
	const open = new Set(needs.map((n) => n.id));
	// Answered items stop being tracked.
	const tracked = await all<{ item_id: string; first_seen: string; last_sent: string | null; sends: number }>('SELECT item_id, first_seen, last_sent, sends FROM needs_reminders WHERE user_id = ?', userId);
	for (const r of tracked) if (!open.has(r.item_id)) await run('DELETE FROM needs_reminders WHERE user_id = ? AND item_id = ?', userId, r.item_id);
	const byId = new Map(tracked.map((r) => [r.item_id, r]));
	const due: typeof needs = [];
	for (const n of needs) {
		const r = byId.get(n.id);
		if (!r) {
			await run('INSERT INTO needs_reminders (user_id, item_id, first_seen, sends) VALUES (?, ?, ?, 0) ON CONFLICT DO NOTHING', userId, n.id, ts);
			continue;
		}
		if (at - Date.parse(r.first_seen) < WAITING_MS) continue;
		if (Number(r.sends) >= MAX_SENDS) continue;
		if (r.last_sent && at - Date.parse(r.last_sent) < EVERY_MS) continue;
		due.push(n);
	}
	if (!due.length) return false;
	for (const n of due) await run('UPDATE needs_reminders SET last_sent = ?, sends = sends + 1 WHERE user_id = ? AND item_id = ?', ts, userId, n.id);

	const first = due[0];
	const title = due.length === 1 ? tl('Still waiting on you: {0}', [first.title]) : tl('{0} things are waiting on you', [String(due.length)]);
	const body = due.length === 1 ? tl('{0}', [first.detail]) : tl('{0}, and {1} more. Open Needs you to catch up.', [first.title, String(due.length - 1)]);
	await notify([userId], { kind: 'needs_reminder', title, body, path: due.length === 1 ? first.href : '/today' });

	// No phone to push to: email instead.
	if (!(await get('SELECT 1 FROM devices WHERE user_id = ?', userId))) {
		const lang = await localeOf(userId);
		const base = publicBase();
		await sendEmail(
			withLocale(lang, () =>
				needsReminderEmail(
					user.email,
					user.name,
					due.map((n) => ({ title: n.title, detail: n.detail, url: `${base}${n.href}` })),
					`${base}/today`,
					`${base}/settings`
				)
			)
		).catch((err) => console.error('[needs] email', userId, err));
	}
	return true;
}
