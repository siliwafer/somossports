import { all, run, now, id, inList } from './db.ts';
import { localeOf, textIn, t, requestLocale, type Msg } from './locale.ts';
import { LOCALES } from '../i18n/core.ts';

export type NotificationKind =
	| 'event_created'
	| 'form_reminder'
	| 'import_update'
	| 'supply_request'
	| 'family_link'
	| 'event_changed'
	| 'event_cancelled'
	| 'weather'
	| 'chat'
	| 'ride'
	| 'rsvp_reminder'
	| 'join_request'
	| 'join_decision'
	| 'live'
	| 'video_ready'
	| 'sub_request'
	| 'sub_offer'
	| 'sub_decision'
	| 'ref_request'
	| 'ref_assignment'
	| 'league'
	| 'safety'
	| 'payment'
	| 'score'
	| 'form'
	| 'free_agent'
	| 'leave'
	| 'trip'
	| 'scout'
	| 'needs_reminder';

/** Everyone connected to a team: staff, guardians of rostered players, player logins. */
export async function teamAudience(teamId: string): Promise<string[]> {
	return (await all<{ id: string }>(
		`SELECT user_id id FROM team_staff WHERE team_id = ?
		 UNION SELECT u.id FROM roster r JOIN players p ON p.id = r.player_id
		   JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = ?
		 UNION SELECT u.id FROM roster r JOIN users u ON u.player_id = r.player_id WHERE r.team_id = ?`,
		teamId,
		teamId,
		teamId
	)).map((r) => r.id);
}

/** Routine updates: their push follows the "Schedule changes" setting. Cancellations and weather always push. */
const ROUTINE = new Set<NotificationKind>(['event_created', 'event_changed', 'ride', 'live', 'score', 'video_ready', 'leave', 'trip']);

interface Notice {
	kind: NotificationKind;
	/** A Msg (from tl()) is written in each recipient's language. */
	title: string | Msg;
	body: string | Msg;
	eventId?: string;
	channelId?: string;
	/** The page this opens in the apps and on the web, e.g. /forms/frm_1?player=ply_2. */
	path?: string;
}

/**
 * Record an in-app notification for each recipient (respecting their
 * preferences) and queue a push to each of their devices.
 */
export async function notify(userIds: string[], notice: Notice, opts: { except?: string } = {}) {
	const unique = [...new Set(userIds)].filter((u) => u !== opts.except);
	if (!unique.length) return;
	// Settings only decide pushes for routine updates. The in-app list always gets every notice, and
	// anything that needs someone (a safety report, a payment, a request, a form) always pushes too.
	const prefColumn = notice.kind === 'chat' ? 'notify_chat' : notice.kind === 'rsvp_reminder' || notice.kind === 'needs_reminder' ? 'notify_reminders' : ROUTINE.has(notice.kind) ? 'notify_changes' : null;
	const pushTo = new Set(
		prefColumn ? (await all<{ id: string }>(`SELECT id FROM users WHERE id IN (${inList(unique)}) AND ${prefColumn} = 1`, ...unique)).map((r) => r.id) : unique
	);
	// Chat is the one kind whose setting also keeps it out entirely (the chat list shows unread counts).
	const recipients = notice.kind === 'chat' ? unique.filter((u) => pushTo.has(u)) : unique;
	const ts = now();
	const translated = typeof notice.title !== 'string' || typeof notice.body !== 'string';
	// Every language, so the feed can follow a reader who switches later.
	const texts = translated ? JSON.stringify(Object.fromEntries(LOCALES.map((l) => [l.id, [textIn(notice.title, l.id), textIn(notice.body, l.id)]]))) : null;
	for (const userId of recipients) {
		const locale = translated ? await localeOf(userId) : 'en';
		const title = textIn(notice.title, locale);
		const body = textIn(notice.body, locale);
		// Chat messages are not stored in the notification feed (the chat list shows unread counts).
		if (notice.kind !== 'chat') {
			await run(
				`INSERT INTO notifications (id, user_id, kind, title, body, texts, event_id, channel_id, path, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				id('ntf'),
				userId,
				notice.kind,
				title,
				body,
				texts,
				notice.eventId ?? null,
				notice.channelId ?? null,
				notice.path ?? null,
				ts
			);
		}
		if (!pushTo.has(userId)) continue;
		for (const device of await all<{ token: string; platform: string; environment: string }>(
			'SELECT token, platform, environment FROM devices WHERE user_id = ?',
			userId
		)) {
			await run(
				'INSERT INTO push_outbox (device_token, platform, environment, payload, created_at) VALUES (?, ?, ?, ?, ?)',
				device.token,
				device.platform,
				device.environment,
				JSON.stringify({
					title,
					body,
					kind: notice.kind,
					eventId: notice.eventId,
					channelId: notice.channelId,
					path: notice.path
				}),
				ts
			);
		}
	}
}

/** A stored notice in the language of this request: its saved translation, or the catalog for older rows. */
export function noticeText(n: { title: string; body: string; texts?: string | null }): { title: string; body: string } {
	const locale = requestLocale();
	if (n.texts) {
		const pair = (JSON.parse(n.texts) as Record<string, [string, string]>)[locale];
		if (pair) return { title: pair[0], body: pair[1] };
	}
	return { title: t(n.title), body: t(n.body) };
}
