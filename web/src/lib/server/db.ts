import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * SQLite storage. One file, created on first use. The schema is the
 * system of record for every client (web, iOS, Android) through the
 * REST API in src/routes/api/v1.
 *
 * Swap for Postgres before production: every query lives in this
 * folder and uses plain SQL with positional parameters.
 */

const SCHEMA = /* sql */ `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS households (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

-- A player is a child (or adult athlete) in a household. Players under 13
-- usually have no login; their guardians act for them.
CREATE TABLE IF NOT EXISTS players (
  id               TEXT PRIMARY KEY,
  household_id     TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  first_name       TEXT NOT NULL,
  last_name        TEXT NOT NULL,
  birthdate        TEXT NOT NULL,           -- YYYY-MM-DD
  color            TEXT NOT NULL,           -- hex, used to colour-code the family calendar
  consent_verified INTEGER NOT NULL DEFAULT 0, -- verifiable parental consent (COPPA) for an under-13 login
  created_at       TEXT NOT NULL
);

-- Every person who signs in. Guardians have household_id set and player_id
-- null. Player logins have player_id set (and the player's household_id).
-- Coaches and club staff may have no household at all.
CREATE TABLE IF NOT EXISTS users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash     TEXT NOT NULL,
  name              TEXT NOT NULL,
  phone             TEXT,
  household_id      TEXT REFERENCES households(id) ON DELETE SET NULL,
  player_id         TEXT UNIQUE REFERENCES players(id) ON DELETE CASCADE,
  notify_changes    INTEGER NOT NULL DEFAULT 1,
  notify_chat       INTEGER NOT NULL DEFAULT 1,
  notify_reminders  INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client      TEXT NOT NULL,                -- web | ios | android
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clubs (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  rankings_enabled INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS club_roles (
  club_id  TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     TEXT NOT NULL CHECK (role IN ('owner','director','registrar','treasurer','scheduler')),
  PRIMARY KEY (club_id, user_id, role)
);

CREATE TABLE IF NOT EXISTS teams (
  id          TEXT PRIMARY KEY,
  club_id     TEXT REFERENCES clubs(id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  sport       TEXT NOT NULL,
  season      TEXT NOT NULL,
  age_group   TEXT,
  color       TEXT NOT NULL,
  timezone    TEXT NOT NULL DEFAULT 'America/Los_Angeles',
  archived    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS team_staff (
  team_id  TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     TEXT NOT NULL CHECK (role IN ('coach','manager')),
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS roster (
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  jersey     TEXT,
  position   TEXT,
  joined_at  TEXT NOT NULL,
  PRIMARY KEY (team_id, player_id)
);

-- Invite codes: join a team as family or staff, or join a household as a co-guardian.
CREATE TABLE IF NOT EXISTS invites (
  code         TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('team_family','team_staff','household')),
  team_id      TEXT REFERENCES teams(id) ON DELETE CASCADE,
  household_id TEXT REFERENCES households(id) ON DELETE CASCADE,
  role         TEXT,
  created_by   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id             TEXT PRIMARY KEY,
  team_id        TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('game','practice','tournament','event')),
  title          TEXT,                       -- free text for practices/events
  opponent       TEXT,
  home_away      TEXT CHECK (home_away IN ('home','away','neutral')),
  starts_at      TEXT NOT NULL,              -- ISO 8601 UTC
  ends_at        TEXT NOT NULL,
  arrive_at      TEXT,
  location_name  TEXT,
  address        TEXT,
  notes          TEXT,
  status         TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  cancel_reason  TEXT,
  sequence       INTEGER NOT NULL DEFAULT 0, -- bumps on every change, for iCal SEQUENCE
  created_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_team_start ON events(team_id, starts_at);

CREATE TABLE IF NOT EXISTS rsvps (
  event_id      TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  status        TEXT NOT NULL CHECK (status IN ('yes','no','maybe')),
  note          TEXT,
  responded_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (event_id, player_id)
);

CREATE TABLE IF NOT EXISTS attendance (
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  present     INTEGER NOT NULL,
  marked_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (event_id, player_id)
);

CREATE TABLE IF NOT EXISTS rides (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  driver_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction   TEXT NOT NULL CHECK (direction IN ('to','from','both')),
  seats       INTEGER NOT NULL,
  note        TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ride_passengers (
  ride_id    TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  added_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (ride_id, player_id)
);

-- Chat. Team channels (team/parents/announcements) get their membership
-- from the roster; direct channels list members explicitly.
CREATE TABLE IF NOT EXISTS channels (
  id          TEXT PRIMARY KEY,
  team_id     TEXT REFERENCES teams(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('team','parents','announcements','direct')),
  name        TEXT NOT NULL,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_members (
  channel_id  TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL DEFAULT 'member', -- member | guardian_copy
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS channel_reads (
  channel_id   TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_seq INTEGER NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  id          TEXT NOT NULL UNIQUE,
  channel_id  TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  sender_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  body        TEXT NOT NULL,
  system      INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_channel ON messages(channel_id, seq);

-- Private calendar feed links (webcal://). The token is the secret.
CREATE TABLE IF NOT EXISTS calendar_feeds (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  scope       TEXT NOT NULL CHECK (scope IN ('household','player','team','mine')),
  scope_id    TEXT,
  alarm_minutes INTEGER NOT NULL DEFAULT 60,
  last_fetched_at TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,   -- event_changed | event_cancelled | weather | event_created | chat | rsvp_reminder
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  event_id    TEXT REFERENCES events(id) ON DELETE CASCADE,
  channel_id  TEXT REFERENCES channels(id) ON DELETE CASCADE,
  read_at     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at);

CREATE TABLE IF NOT EXISTS devices (
  token       TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform    TEXT NOT NULL CHECK (platform IN ('ios','android','web')),
  updated_at  TEXT NOT NULL
);

-- Delivery queue for push notifications (APNs / FCM). See push.ts.
CREATE TABLE IF NOT EXISTS push_outbox (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  device_token  TEXT NOT NULL,
  platform      TEXT NOT NULL,
  payload       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',
  created_at    TEXT NOT NULL
);
`;

let instance: DatabaseSync | null = null;

export function db(): DatabaseSync {
	if (instance) return instance;
	const file = process.env.TEAMLEDGER_DB ?? resolve('data/teamledger.db');
	if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
	instance = new DatabaseSync(file);
	instance.exec(SCHEMA);
	return instance;
}

/** For tests: use a fresh database. */
export function resetDb(file = ':memory:') {
	instance?.close();
	instance = null;
	process.env.TEAMLEDGER_DB = file;
	return db();
}

type Param = string | number | null | bigint | Uint8Array;

export function all<T>(sql: string, ...params: Param[]): T[] {
	return db().prepare(sql).all(...params) as T[];
}

export function get<T>(sql: string, ...params: Param[]): T | undefined {
	return db().prepare(sql).get(...params) as T | undefined;
}

export function run(sql: string, ...params: Param[]) {
	return db().prepare(sql).run(...params);
}

export function tx<T>(fn: () => T): T {
	const d = db();
	d.exec('BEGIN');
	try {
		const out = fn();
		d.exec('COMMIT');
		return out;
	} catch (err) {
		d.exec('ROLLBACK');
		throw err;
	}
}

export function now() {
	return new Date().toISOString();
}

export function id(prefix: string) {
	return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

/** Short human-friendly code for invites, e.g. "K7Q-4MZ". */
export function inviteCode() {
	const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
	const bytes = crypto.getRandomValues(new Uint8Array(6));
	const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
	return `${chars.slice(0, 3).join('')}-${chars.slice(3).join('')}`;
}

/** Long unguessable token for calendar feeds and sessions. */
export function secretToken(bytes = 24) {
	return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('base64url');
}
