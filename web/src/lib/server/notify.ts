import { all, run, now, id } from './db.ts';

export type NotificationKind =
	| 'event_created'
	| 'event_changed'
	| 'event_cancelled'
	| 'weather'
	| 'chat'
	| 'ride'
	| 'rsvp_reminder';

/** Everyone connected to a team: staff, guardians of rostered players, player logins. */
export function teamAudience(teamId: string): string[] {
	return all<{ id: string }>(
		`SELECT user_id id FROM team_staff WHERE team_id = ?
		 UNION SELECT u.id FROM roster r JOIN players p ON p.id = r.player_id
		   JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = ?
		 UNION SELECT u.id FROM roster r JOIN users u ON u.player_id = r.player_id WHERE r.team_id = ?`,
		teamId,
		teamId,
		teamId
	).map((r) => r.id);
}

interface Notice {
	kind: NotificationKind;
	title: string;
	body: string;
	eventId?: string;
	channelId?: string;
}

/**
 * Record an in-app notification for each recipient (respecting their
 * preferences) and queue a push to each of their devices.
 */
export function notify(userIds: string[], notice: Notice, opts: { except?: string } = {}) {
	const prefColumn = notice.kind === 'chat' ? 'notify_chat' : notice.kind === 'rsvp_reminder' ? 'notify_reminders' : 'notify_changes';
	const unique = [...new Set(userIds)].filter((u) => u !== opts.except);
	if (!unique.length) return;
	const placeholders = unique.map(() => '?').join(',');
	const wanting = all<{ id: string }>(
		`SELECT id FROM users WHERE id IN (${placeholders}) AND ${prefColumn} = 1`,
		...unique
	).map((r) => r.id);
	// Cancellations and weather always go out: families must not miss them.
	const recipients = notice.kind === 'event_cancelled' || notice.kind === 'weather' ? unique : wanting;
	const ts = now();
	for (const userId of recipients) {
		// Chat messages are not stored in the notification feed (the chat list shows unread counts).
		if (notice.kind !== 'chat') {
			run(
				`INSERT INTO notifications (id, user_id, kind, title, body, event_id, channel_id, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				id('ntf'),
				userId,
				notice.kind,
				notice.title,
				notice.body,
				notice.eventId ?? null,
				notice.channelId ?? null,
				ts
			);
		}
		for (const device of all<{ token: string; platform: string }>(
			'SELECT token, platform FROM devices WHERE user_id = ?',
			userId
		)) {
			run(
				'INSERT INTO push_outbox (device_token, platform, payload, created_at) VALUES (?, ?, ?, ?)',
				device.token,
				device.platform,
				JSON.stringify({
					title: notice.title,
					body: notice.body,
					kind: notice.kind,
					eventId: notice.eventId,
					channelId: notice.channelId
				}),
				ts
			);
		}
	}
}
