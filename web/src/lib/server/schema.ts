/**
 * Database migrations, applied in order on startup (see db.ts). Never edit a
 * migration that has shipped: add a new one.
 *
 * Timestamps are ISO 8601 UTC strings (TEXT), which sort correctly and match
 * what the API sends. Flags are INTEGER 0/1.
 */
export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
	{
		version: 1,
		name: 'initial schema',
		sql: /* sql */ `
CREATE TABLE households (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

-- A player is a child (or adult athlete) in a household. Players under 13
-- usually have no login; their guardians act for them.
CREATE TABLE players (
  id                   TEXT PRIMARY KEY,
  household_id         TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  first_name           TEXT NOT NULL,
  last_name            TEXT NOT NULL,
  birthdate            TEXT NOT NULL,           -- YYYY-MM-DD
  color                TEXT NOT NULL,           -- hex, colour-codes the family calendar
  consent_verified     INTEGER NOT NULL DEFAULT 0, -- verified parental consent (COPPA) for an under-13 login
  consent_verified_at  TEXT,
  consent_method       TEXT,                    -- e.g. email_plus
  consent_by           TEXT,                    -- guardian user id who consented
  created_at           TEXT NOT NULL
);
CREATE INDEX players_household ON players(household_id);

-- Every person who signs in. Guardians have household_id set and player_id
-- null. Player logins have player_id set (and the player's household_id).
-- Coaches and club staff may have no household at all.
CREATE TABLE users (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL,
  email_verified_at  TEXT,
  password_hash      TEXT NOT NULL,
  password_changed_at TEXT,
  name               TEXT NOT NULL,
  phone              TEXT,
  household_id       TEXT REFERENCES households(id) ON DELETE SET NULL,
  player_id          TEXT UNIQUE REFERENCES players(id) ON DELETE CASCADE,
  notify_changes     INTEGER NOT NULL DEFAULT 1,
  notify_chat        INTEGER NOT NULL DEFAULT 1,
  notify_reminders   INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT NOT NULL
);
CREATE UNIQUE INDEX users_email ON users (lower(email));
CREATE INDEX users_household ON users(household_id);

CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client      TEXT NOT NULL,                -- web | ios | android
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- One-time links sent by email: verify an address, reset a password, give
-- or revoke parental consent. Only a hash of the token is stored.
CREATE TABLE auth_tokens (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('verify_email','reset_password','consent','consent_revoke')),
  data        TEXT,                         -- JSON, e.g. the pending child login
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX auth_tokens_user ON auth_tokens(user_id, kind);

-- Fixed-window counters for rate limiting (shared by every app instance).
CREATE TABLE rate_limits (
  key           TEXT PRIMARY KEY,
  window_start  BIGINT NOT NULL,
  count         INTEGER NOT NULL
);

CREATE TABLE clubs (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  rankings_enabled INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE club_roles (
  club_id  TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     TEXT NOT NULL CHECK (role IN ('owner','director','registrar','treasurer','scheduler')),
  PRIMARY KEY (club_id, user_id, role)
);

CREATE TABLE teams (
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

CREATE TABLE team_staff (
  team_id  TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     TEXT NOT NULL CHECK (role IN ('coach','manager')),
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX team_staff_user ON team_staff(user_id);

CREATE TABLE roster (
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  jersey     TEXT,
  position   TEXT,
  joined_at  TEXT NOT NULL,
  PRIMARY KEY (team_id, player_id)
);
CREATE INDEX roster_player ON roster(player_id);

-- Invite codes: join a team as family or staff, or join a household as a co-guardian.
CREATE TABLE invites (
  code         TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('team_family','team_staff','household')),
  team_id      TEXT REFERENCES teams(id) ON DELETE CASCADE,
  household_id TEXT REFERENCES households(id) ON DELETE CASCADE,
  role         TEXT,
  created_by   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE events (
  id             TEXT PRIMARY KEY,
  team_id        TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('game','practice','tournament','event')),
  title          TEXT,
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
CREATE INDEX events_team_start ON events(team_id, starts_at);

CREATE TABLE rsvps (
  event_id      TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  status        TEXT NOT NULL CHECK (status IN ('yes','no','maybe')),
  note          TEXT,
  responded_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (event_id, player_id)
);

CREATE TABLE attendance (
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  present     INTEGER NOT NULL,
  marked_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (event_id, player_id)
);

CREATE TABLE rides (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  driver_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction   TEXT NOT NULL CHECK (direction IN ('to','from','both')),
  seats       INTEGER NOT NULL,
  note        TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX rides_event ON rides(event_id);

CREATE TABLE ride_passengers (
  ride_id    TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  added_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (ride_id, player_id)
);

-- Chat. Team channels (team/parents/announcements) get their membership
-- from the roster; direct channels list members explicitly.
CREATE TABLE channels (
  id          TEXT PRIMARY KEY,
  team_id     TEXT REFERENCES teams(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('team','parents','announcements','direct')),
  name        TEXT NOT NULL,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX channels_team ON channels(team_id);

CREATE TABLE channel_members (
  channel_id  TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL DEFAULT 'member', -- member | guardian_copy
  PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX channel_members_user ON channel_members(user_id);

CREATE TABLE channel_reads (
  channel_id    TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_seq BIGINT NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE messages (
  seq         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id          TEXT NOT NULL UNIQUE,
  channel_id  TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  sender_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  body        TEXT NOT NULL,
  system      INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX messages_channel ON messages(channel_id, seq);
CREATE INDEX messages_sender ON messages(sender_id);

-- Private calendar feed links (webcal://). The token is the secret.
CREATE TABLE calendar_feeds (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token           TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  scope           TEXT NOT NULL CHECK (scope IN ('household','player','team','mine')),
  scope_id        TEXT,
  alarm_minutes   INTEGER NOT NULL DEFAULT 60,
  last_fetched_at TEXT,
  created_at      TEXT NOT NULL
);

CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  event_id    TEXT REFERENCES events(id) ON DELETE CASCADE,
  channel_id  TEXT REFERENCES channels(id) ON DELETE CASCADE,
  read_at     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX notifications_user ON notifications(user_id, created_at);

CREATE TABLE devices (
  token       TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform    TEXT NOT NULL CHECK (platform IN ('ios','android','web')),
  updated_at  TEXT NOT NULL
);
CREATE INDEX devices_user ON devices(user_id);

-- Delivery queue for push notifications (APNs / FCM). See push.ts.
CREATE TABLE push_outbox (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_token  TEXT NOT NULL,
  platform      TEXT NOT NULL,
  payload       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',
  attempts      INTEGER NOT NULL DEFAULT 0,
  last_error    TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX push_outbox_pending ON push_outbox(status, id)
`
	},
	{
		version: 2,
		name: 'push delivery',
		sql: /* sql */ `
-- iOS builds from Xcode get sandbox APNs tokens; TestFlight and App Store builds get production ones.
ALTER TABLE devices ADD COLUMN environment TEXT NOT NULL DEFAULT 'production';
-- A device is tied to the session that registered it, so signing out (or a password
-- reset that signs every device out) stops its pushes. Apps re-register on launch.
DELETE FROM devices;
ALTER TABLE devices ADD COLUMN session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE;
CREATE INDEX devices_session ON devices(session_hash);
ALTER TABLE push_outbox ADD COLUMN environment TEXT NOT NULL DEFAULT 'production';
-- Retry backoff: a failed push waits until this time before the next attempt.
ALTER TABLE push_outbox ADD COLUMN not_before TEXT
`
	}
];
