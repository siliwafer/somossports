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
	},
	{
		version: 3,
		name: 'discover and join requests',
		sql: /* sql */ `
-- A listed team shows up in Discover for families looking for a team. Nothing
-- about its players is public: only the team's own details below.
ALTER TABLE teams ADD COLUMN listed INTEGER NOT NULL DEFAULT 0;
-- recruiting: taking join requests from Discover.
ALTER TABLE teams ADD COLUMN recruiting INTEGER NOT NULL DEFAULT 1;
ALTER TABLE teams ADD COLUMN level TEXT NOT NULL DEFAULT 'rec' CHECK (level IN ('rec','club','school','adult'));
ALTER TABLE teams ADD COLUMN gender TEXT CHECK (gender IN ('coed','girls','boys'));
ALTER TABLE teams ADD COLUMN city TEXT;
ALTER TABLE teams ADD COLUMN about TEXT;
CREATE INDEX teams_listed ON teams(listed, sport);

-- A guardian asks for their player to join a listed team; staff accept or decline.
CREATE TABLE join_requests (
  id            TEXT PRIMARY KEY,
  team_id       TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  requested_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  message       TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','withdrawn')),
  decided_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at    TEXT,
  created_at    TEXT NOT NULL
);
CREATE UNIQUE INDEX join_requests_open ON join_requests(team_id, player_id) WHERE status = 'pending';
CREATE INDEX join_requests_player ON join_requests(player_id)
`
	},
	{
		version: 4,
		name: 'organizations, brackets, referees, subs, streams',
		sql: /* sql */ `
-- Organizations (rec centers, leagues, schools) run leagues of divisions; teams register into a division.
CREATE TABLE organizations (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'rec_center' CHECK (kind IN ('rec_center','league','school','club')),
  city        TEXT,
  about       TEXT,
  created_at  TEXT NOT NULL
);
CREATE TABLE org_roles (
  org_id   TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     TEXT NOT NULL CHECK (role IN ('admin','scheduler','ref_coordinator')),
  PRIMARY KEY (org_id, user_id, role)
);
CREATE INDEX org_roles_user ON org_roles(user_id);
CREATE TABLE leagues (
  id                 TEXT PRIMARY KEY,
  org_id             TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name               TEXT NOT NULL,
  sport              TEXT NOT NULL,
  season             TEXT NOT NULL,
  registration_open  INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT NOT NULL
);
CREATE INDEX leagues_org ON leagues(org_id);
CREATE TABLE divisions (
  id          TEXT PRIMARY KEY,
  league_id   TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  age_group   TEXT,
  gender      TEXT NOT NULL DEFAULT 'coed' CHECK (gender IN ('coed','girls','boys','women','men','open')),
  format      TEXT NOT NULL DEFAULT 'single_elim' CHECK (format IN ('single_elim','round_robin')),
  max_teams   INTEGER,
  created_at  TEXT NOT NULL
);
CREATE INDEX divisions_league ON divisions(league_id);
CREATE TABLE division_teams (
  division_id  TEXT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  team_id      TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  seed         INTEGER,
  registered_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (division_id, team_id)
);
CREATE INDEX division_teams_team ON division_teams(team_id);
-- A bracket or round-robin game. Each side's copy lives on its team schedule as an event with match_id.
CREATE TABLE matches (
  id              TEXT PRIMARY KEY,
  division_id     TEXT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  round           INTEGER NOT NULL,
  slot            INTEGER NOT NULL,
  home_team_id    TEXT REFERENCES teams(id) ON DELETE SET NULL,
  away_team_id    TEXT REFERENCES teams(id) ON DELETE SET NULL,
  starts_at       TEXT,
  ends_at         TEXT,
  location_name   TEXT,
  address         TEXT,
  home_score      INTEGER,
  away_score      INTEGER,
  winner_team_id  TEXT REFERENCES teams(id) ON DELETE SET NULL,
  next_match_id   TEXT REFERENCES matches(id) ON DELETE SET NULL,
  next_side       TEXT CHECK (next_side IN ('home','away')),
  status          TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','final','cancelled')),
  created_at      TEXT NOT NULL
);
CREATE INDEX matches_division ON matches(division_id, round, slot);
ALTER TABLE events ADD COLUMN match_id TEXT REFERENCES matches(id) ON DELETE SET NULL;
CREATE INDEX events_match ON events(match_id);

-- Referees: anyone can say they ref; organizations and coaches assign or request them.
CREATE TABLE referee_profiles (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sports      TEXT NOT NULL DEFAULT '',
  city        TEXT,
  bio         TEXT,
  available   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);
CREATE TABLE ref_assignments (
  id           TEXT PRIMARY KEY,
  match_id     TEXT REFERENCES matches(id) ON DELETE CASCADE,
  event_id     TEXT REFERENCES events(id) ON DELETE CASCADE,
  ref_user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL DEFAULT 'referee' CHECK (role IN ('referee','assistant','scorekeeper')),
  -- assigned: confirmed by whoever placed them; requested: waiting for the ref to say yes.
  status       TEXT NOT NULL CHECK (status IN ('requested','accepted','declined','assigned','cancelled')),
  org_id       TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  assigned_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  note         TEXT,
  created_at   TEXT NOT NULL,
  decided_at   TEXT,
  CHECK (match_id IS NOT NULL OR event_id IS NOT NULL)
);
CREATE INDEX ref_assignments_ref ON ref_assignments(ref_user_id, status);
CREATE INDEX ref_assignments_match ON ref_assignments(match_id);
CREATE INDEX ref_assignments_event ON ref_assignments(event_id);

-- Subs: a team asks for extra players for one event; players (or their guardians) offer.
CREATE TABLE sub_requests (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  team_id     TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  spots       INTEGER NOT NULL DEFAULT 1,
  position    TEXT,
  note        TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','filled','cancelled')),
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX sub_requests_open ON sub_requests(status, event_id);
CREATE TABLE sub_offers (
  id          TEXT PRIMARY KEY,
  request_id  TEXT NOT NULL REFERENCES sub_requests(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  offered_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  message     TEXT,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','withdrawn')),
  decided_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at  TEXT,
  created_at  TEXT NOT NULL,
  UNIQUE (request_id, player_id)
);
CREATE INDEX sub_offers_player ON sub_offers(player_id, status);

-- Game video: parents stream through the media provider, which records as it goes.
CREATE TABLE streams (
  id                TEXT PRIMARY KEY,
  event_id          TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  started_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  title             TEXT,
  provider          TEXT NOT NULL,
  provider_ref      TEXT,
  ingest_url        TEXT,
  stream_key        TEXT,
  whip_url          TEXT,
  live_playback_url TEXT,
  status            TEXT NOT NULL CHECK (status IN ('live','processing','ready','failed')),
  started_at        TEXT NOT NULL,
  ended_at          TEXT,
  duration_seconds  REAL,
  recording_url     TEXT,
  playback_url      TEXT,
  archive_ref       TEXT,
  error             TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX streams_event ON streams(event_id);
CREATE INDEX streams_status ON streams(status);
-- Coaches tag what happened (team-visible); players and their families mark moments (family-visible).
CREATE TABLE stream_markers (
  id          TEXT PRIMARY KEY,
  stream_id   TEXT NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
  at_seconds  REAL NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('score','penalty','save','foul','substitution','highlight','note','moment')),
  label       TEXT,
  player_id   TEXT REFERENCES players(id) ON DELETE SET NULL,
  visibility  TEXT NOT NULL CHECK (visibility IN ('team','family')),
  household_id TEXT REFERENCES households(id) ON DELETE CASCADE,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX stream_markers_stream ON stream_markers(stream_id, at_seconds);
CREATE TABLE clips (
  id             TEXT PRIMARY KEY,
  stream_id      TEXT NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
  start_seconds  REAL NOT NULL,
  end_seconds    REAL NOT NULL,
  title          TEXT,
  created_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','failed')),
  file_url       TEXT,
  archive_ref    TEXT,
  playback_url   TEXT,
  error          TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX clips_stream ON clips(stream_id);
CREATE TABLE profile_posts (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clip_id     TEXT NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  caption     TEXT,
  visibility  TEXT NOT NULL CHECK (visibility IN ('family','public')),
  created_at  TEXT NOT NULL
);
CREATE INDEX profile_posts_user ON profile_posts(user_id, created_at)
`
	},
	{
		version: 5,
		name: 'roles, organizer tools, payments, live scores, forms, public pages, drive times, safer chat',
		sql: /* sql */ `
-- What brought someone here (parent, player, coach, ref, organizer), picked at sign-up.
ALTER TABLE users ADD COLUMN roles TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN onboarded_at TEXT;
-- Where drive times start when the device can't share its location.
ALTER TABLE users ADD COLUMN home_address TEXT;
ALTER TABLE users ADD COLUMN home_lat DOUBLE PRECISION;
ALTER TABLE users ADD COLUMN home_lng DOUBLE PRECISION;
-- An adult athlete's own player record (they play on rosters like anyone else).
ALTER TABLE players ADD COLUMN self_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;

-- Players who'll sub for other teams.
CREATE TABLE sub_availability (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  sports      TEXT NOT NULL DEFAULT '',
  positions   TEXT,
  city        TEXT,
  max_miles   INTEGER,
  available   INTEGER NOT NULL DEFAULT 1,
  updated_at  TEXT NOT NULL
);

-- Individuals signing up for a league division on their own; the organizer places them on a team.
CREATE TABLE free_agents (
  id           TEXT PRIMARY KEY,
  division_id  TEXT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  positions    TEXT,
  note         TEXT,
  status       TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','placed','withdrawn')),
  team_id      TEXT REFERENCES teams(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL,
  UNIQUE (division_id, player_id)
);

-- Organization-wide coaches' channel.
ALTER TABLE channels ADD COLUMN org_id TEXT REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE channels DROP CONSTRAINT IF EXISTS channels_kind_check;
ALTER TABLE channels ADD CONSTRAINT channels_kind_check CHECK (kind IN ('team','parents','announcements','direct','org'));
INSERT INTO channels (id, kind, name, org_id, created_at) SELECT 'chn_org_' || id, 'org', 'Coaches', id, created_at FROM organizations;

-- Safer chat: reports, and messages involving minors can't be deleted.
ALTER TABLE messages ADD COLUMN deleted_at TEXT;
CREATE TABLE message_reports (
  id           TEXT PRIMARY KEY,
  message_id   TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  reporter_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolved_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL
);

-- Payments: a charge (registration fee, dues, a split expense) and one line per payer.
ALTER TABLE divisions ADD COLUMN fee_cents INTEGER;
CREATE TABLE charges (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('registration','dues','expense')),
  org_id        TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  team_id       TEXT REFERENCES teams(id) ON DELETE CASCADE,
  division_id   TEXT REFERENCES divisions(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  note          TEXT,
  amount_cents  INTEGER NOT NULL,
  due_at        TEXT,
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL
);
CREATE TABLE payments (
  id            TEXT PRIMARY KEY,
  charge_id     TEXT NOT NULL REFERENCES charges(id) ON DELETE CASCADE,
  household_id  TEXT REFERENCES households(id) ON DELETE CASCADE,
  payer_team_id TEXT REFERENCES teams(id) ON DELETE CASCADE,
  player_id     TEXT REFERENCES players(id) ON DELETE SET NULL,
  amount_cents  INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','waived')),
  checkout_id   TEXT,
  method        TEXT,
  paid_at       TEXT,
  paid_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  reminded_at   TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX payments_charge ON payments(charge_id);
CREATE INDEX payments_household ON payments(household_id, status);

-- Live score and stats, kept from the team's side (us/them).
ALTER TABLE events ADD COLUMN scorekeeper_id TEXT REFERENCES users(id) ON DELETE SET NULL;
CREATE TABLE game_scores (
  event_id    TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  us          INTEGER NOT NULL DEFAULT 0,
  them        INTEGER NOT NULL DEFAULT 0,
  period      TEXT,
  status      TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live','final')),
  updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TEXT NOT NULL
);
CREATE TABLE stat_entries (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id   TEXT REFERENCES players(id) ON DELETE CASCADE,
  side        TEXT NOT NULL DEFAULT 'us' CHECK (side IN ('us','them')),
  stat        TEXT NOT NULL,
  points      INTEGER NOT NULL DEFAULT 0,
  period      TEXT,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX stat_entries_event ON stat_entries(event_id);
CREATE INDEX stat_entries_player ON stat_entries(player_id);

-- Forms (waivers, medical) for a team or a whole league, and each player's answers.
-- Eligibility: players' birthdates must fall in [born_after, born_before].
ALTER TABLE divisions ADD COLUMN born_after TEXT;
ALTER TABLE divisions ADD COLUMN born_before TEXT;
CREATE TABLE forms (
  id          TEXT PRIMARY KEY,
  org_id      TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  league_id   TEXT REFERENCES leagues(id) ON DELETE CASCADE,
  team_id     TEXT REFERENCES teams(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('waiver','medical','custom')),
  title       TEXT NOT NULL,
  body        TEXT,
  fields      TEXT NOT NULL DEFAULT '[]',
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);
CREATE TABLE form_responses (
  id           TEXT PRIMARY KEY,
  form_id      TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  answers      TEXT NOT NULL DEFAULT '{}',
  signed_name  TEXT NOT NULL,
  signed_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  signed_at    TEXT NOT NULL,
  UNIQUE (form_id, player_id)
);

-- Public league pages.
ALTER TABLE organizations ADD COLUMN slug TEXT;
ALTER TABLE organizations ADD COLUMN public INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX organizations_slug ON organizations(slug);

-- Drive times: where each event is, looked up once.
ALTER TABLE events ADD COLUMN lat DOUBLE PRECISION;
ALTER TABLE events ADD COLUMN lng DOUBLE PRECISION;
ALTER TABLE events ADD COLUMN geocoded_at TEXT
`
	},
	{
		version: 6,
		name: 'processing fees added to what payers are charged',
		sql: /* sql */ `
-- Our fee, as a percent of the price. NULL uses the global default (PLATFORM_FEE_PERCENT).
-- Set by Somos Sports (scripts/fees.ts), never shown to organizations or coaches.
ALTER TABLE organizations ADD COLUMN fee_percent DOUBLE PRECISION;
ALTER TABLE teams ADD COLUMN fee_percent DOUBLE PRECISION;
-- What the payer is charged for a line: the price plus our fee plus card processing, so the
-- organization or team receives exactly amount_cents. Worked out when the line is created.
ALTER TABLE payments ADD COLUMN charged_cents INTEGER;
ALTER TABLE payments ADD COLUMN platform_cents INTEGER;
ALTER TABLE payments ADD COLUMN processing_cents INTEGER;
ALTER TABLE payments ADD COLUMN fee_percent DOUBLE PRECISION
`
	},
	{
		version: 7,
		name: 'private player profiles, trips, expos and scouts',
		sql: /* sql */ `
-- A player's private details. Only the player, their guardians, and the staff of
-- teams the player chose to share with (profile_shares) can see them.
CREATE TABLE player_profiles (
  player_id      TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  email          TEXT,
  phone          TEXT,
  school         TEXT,
  grad_date      TEXT,
  gpa            DOUBLE PRECISION,
  photo          TEXT,
  photo_at       TEXT,
  updated_at     TEXT NOT NULL
);
CREATE TABLE profile_shares (
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (player_id, team_id)
);
CREATE INDEX profile_shares_team ON profile_shares(team_id);

-- Trips: hotel, rooming list, flights and chaperones for away travel. Rooms, flights
-- and chaperones are small lists edited together, kept as JSON.
CREATE TABLE trips (
  id              TEXT PRIMARY KEY,
  team_id         TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  notes           TEXT,
  hotel_name      TEXT,
  hotel_address   TEXT,
  hotel_phone     TEXT,
  check_in        TEXT,
  check_out       TEXT,
  rooms           TEXT NOT NULL DEFAULT '[]',
  flights         TEXT NOT NULL DEFAULT '[]',
  chaperones      TEXT NOT NULL DEFAULT '[]',
  created_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX trips_team ON trips(team_id);
ALTER TABLE events ADD COLUMN trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL;

-- Expos and showcases: on the schedule, never in standings or brackets.
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_type_check;
ALTER TABLE events ADD CONSTRAINT events_type_check CHECK (type IN ('game','practice','tournament','event','expo'));

-- Scouts and recruiters coming to an event.
CREATE TABLE event_scouts (
  id           TEXT PRIMARY KEY,
  event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  organization TEXT,
  title        TEXT,
  email        TEXT,
  notes        TEXT,
  added_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX event_scouts_event ON event_scouts(event_id)
`
	},
	{
		version: 8,
		name: 'recruiting links, trip checklists, costs and check-ins',
		sql: /* sql */ `
-- A player's profile shared with one scout or coach by private link; we count opens.
CREATE TABLE share_links (
  id              TEXT PRIMARY KEY,
  token           TEXT NOT NULL UNIQUE,
  player_id       TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  scout_id        TEXT REFERENCES event_scouts(id) ON DELETE SET NULL,
  recipient_name  TEXT NOT NULL,
  recipient_org   TEXT,
  recipient_email TEXT,
  include         TEXT NOT NULL DEFAULT '[]',
  clip_ids        TEXT NOT NULL DEFAULT '[]',
  note            TEXT,
  views           INTEGER NOT NULL DEFAULT 0,
  first_viewed_at TEXT,
  last_viewed_at  TEXT,
  expires_at      TEXT NOT NULL,
  revoked_at      TEXT,
  created_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX share_links_player ON share_links(player_id);

-- Trips: a packing list families tick off, the cost charge, and where the hotel is.
ALTER TABLE trips ADD COLUMN checklist TEXT NOT NULL DEFAULT '[]';
ALTER TABLE trips ADD COLUMN charge_id TEXT REFERENCES charges(id) ON DELETE SET NULL;
ALTER TABLE trips ADD COLUMN hotel_lat DOUBLE PRECISION;
ALTER TABLE trips ADD COLUMN hotel_lng DOUBLE PRECISION;
ALTER TABLE trips ADD COLUMN hotel_geocoded_at TEXT;
CREATE TABLE trip_checks (
  trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  checked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  checked_at TEXT NOT NULL,
  PRIMARY KEY (trip_id, item_id, player_id)
);
-- Chaperones tick players off as they depart, land, reach the hotel, get home.
CREATE TABLE trip_checkins (
  trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  stage      TEXT NOT NULL CHECK (stage IN ('departed','landed','hotel','home')),
  by_user    TEXT REFERENCES users(id) ON DELETE SET NULL,
  at         TEXT NOT NULL,
  PRIMARY KEY (trip_id, player_id, stage)
)
`
	},
	{
		version: 9,
		name: 'language',
		sql: /* sql */ `
-- en, es or zh. NULL follows the device or browser (device_locale, seen on each request).
ALTER TABLE users ADD COLUMN locale TEXT;
ALTER TABLE users ADD COLUMN device_locale TEXT
`
	},
	{
		version: 10,
		name: 'notification_languages',
		sql: /* sql */ `
-- {"en":[title, body], "es":[…], "zh":[…]} for notices written by the app, so the
-- feed follows the reader's current language. NULL for text people wrote themselves.
ALTER TABLE notifications ADD COLUMN texts TEXT
`
	},
	{
		version: 11,
		name: 'chat_attachments',
		sql: /* sql */ `
-- Photos and documents sent in chat. Kept with the message (base64), served only
-- through signed URLs handed to the conversation's members.
CREATE TABLE message_attachments (
  id          TEXT PRIMARY KEY,
  message_id  TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  channel_id  TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('photo','file')),
  name        TEXT NOT NULL,
  type        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  data        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX message_attachments_message ON message_attachments(message_id);
CREATE INDEX message_attachments_channel ON message_attachments(channel_id, created_at);
`
	},
	{
		version: 12,
		name: 'notification_paths',
		sql: /* sql */ `
-- The page a notice opens, e.g. /forms/frm_123?player=ply_456 for a form reminder.
ALTER TABLE notifications ADD COLUMN path TEXT
`
	},
	{
		version: 13,
		name: 'data_imports',
		sql: /* sql */ `
-- Bringing a team's, club's or organization's existing data in: uploaded files,
-- what we read out of them (a roster, a schedule, a form) for the customer to
-- review and apply, and anything left for Somos Sports staff to process by hand.
CREATE TABLE imports (
  id          TEXT PRIMARY KEY,
  scope_kind  TEXT NOT NULL CHECK (scope_kind IN ('team','club','org')),
  scope_id    TEXT NOT NULL,
  title       TEXT NOT NULL,
  note        TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','submitted','in_progress','done')),
  created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX imports_scope ON imports(scope_kind, scope_id);
CREATE INDEX imports_status ON imports(status, updated_at);
CREATE TABLE import_files (
  id               TEXT PRIMARY KEY,
  import_id        TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  type             TEXT NOT NULL,
  size             INTEGER NOT NULL,
  data             TEXT NOT NULL,                 -- base64; empty for data typed in
  kind             TEXT NOT NULL DEFAULT 'other',
  kind_source      TEXT NOT NULL DEFAULT 'rule',  -- rule | ai | person | staff
  status           TEXT NOT NULL DEFAULT 'received',
  proposal         TEXT,                          -- JSON: rows to review and apply
  note             TEXT,
  applied_summary  TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX import_files_import ON import_files(import_id, created_at);
CREATE TABLE import_messages (
  id          TEXT PRIMARY KEY,
  import_id   TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  staff       INTEGER NOT NULL DEFAULT 0,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX import_messages_import ON import_messages(import_id, created_at);
-- Claude API spend on imports, to keep it under the monthly cap.
CREATE TABLE ai_usage (
  id             TEXT PRIMARY KEY,
  import_id      TEXT REFERENCES imports(id) ON DELETE SET NULL,
  file_id        TEXT,
  model          TEXT NOT NULL,
  input_tokens   INTEGER NOT NULL,
  output_tokens  INTEGER NOT NULL,
  cost_usd       DOUBLE PRECISION NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX ai_usage_created ON ai_usage(created_at);
`
	},
	{
		version: 14,
		name: 'family_links',
		sql: /* sql */ `
-- Families brought in by a roster import, until a parent's account is linked to them.
-- The imported kids wait in their own household; the code is a household invite, so
-- signing up with it joins that household, and a parent who already has an account
-- confirms which of their kids is which.
CREATE TABLE family_links (
  id              TEXT PRIMARY KEY,
  team_id         TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  household_id    TEXT REFERENCES households(id) ON DELETE SET NULL,
  code            TEXT NOT NULL UNIQUE,
  guardian_name   TEXT,
  guardian_email  TEXT,
  players         TEXT NOT NULL,                 -- JSON [{id, firstName, lastName}]
  status          TEXT NOT NULL DEFAULT 'unsent' CHECK (status IN ('unsent','invited','linked','declined')),
  import_file_id  TEXT,
  created_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  sent_at         TEXT,
  send_count      INTEGER NOT NULL DEFAULT 0,
  linked_user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  linked_at       TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX family_links_team ON family_links(team_id, status);
CREATE INDEX family_links_email ON family_links(lower(guardian_email));
-- The team a roster was applied to, to send the coach on to its families.
ALTER TABLE import_files ADD COLUMN applied_team_id TEXT;
`
	},
	{
		version: 15,
		name: 'player_instagram',
		sql: /* sql */ `
-- A player's Instagram handle (without the @), optional; shared with a scout only when picked.
ALTER TABLE player_profiles ADD COLUMN instagram TEXT
`
	},
	{
		version: 16,
		name: 'venues',
		sql: /* sql */ `
-- Ticketing staff run an organization's venues and ticket sales; scanners only check tickets in at the gate.
ALTER TABLE org_roles DROP CONSTRAINT IF EXISTS org_roles_role_check;
ALTER TABLE org_roles ADD CONSTRAINT org_roles_role_check CHECK (role IN ('admin','scheduler','ref_coordinator','ticketing','scanner'));
-- A facility an organization runs, with its seating chart: a top-down image (base64 JPEG/PNG)
-- that sections and seats are drawn over. Positions are fractions (0..1) of the image's width and height.
CREATE TABLE venues (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  address       TEXT,
  image         TEXT,
  image_width   INTEGER,
  image_height  INTEGER,
  image_at      TEXT,
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX venues_org ON venues(org_id);
-- A section: reserved seating (seats below) or general admission (a capacity, no seats).
-- shape is a JSON array of [x, y] points, the polygon drawn over the image.
CREATE TABLE venue_sections (
  id          TEXT PRIMARY KEY,
  venue_id    TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('reserved','ga')),
  shape       TEXT NOT NULL DEFAULT '[]',
  color       TEXT NOT NULL DEFAULT '#2f6fde',
  capacity    INTEGER,
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX venue_sections_venue ON venue_sections(venue_id, sort);
CREATE TABLE venue_seats (
  id          TEXT PRIMARY KEY,
  venue_id    TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  section_id  TEXT NOT NULL REFERENCES venue_sections(id) ON DELETE CASCADE,
  row_label   TEXT NOT NULL,
  seat_label  TEXT NOT NULL,
  x           REAL NOT NULL,
  y           REAL NOT NULL,
  accessible  INTEGER NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (section_id, row_label, seat_label)
);
CREATE INDEX venue_seats_venue ON venue_seats(venue_id)
`
	},
	{
		version: 17,
		name: 'ticket_sales',
		sql: /* sql */ `
-- A game or event an organization sells tickets for, at one of its venues. It can stand for a
-- league game (match_id) or stand alone. code is the unguessable part of its public sale link.
CREATE TABLE ticket_events (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  venue_id      TEXT NOT NULL REFERENCES venues(id) ON DELETE RESTRICT,
  match_id      TEXT REFERENCES matches(id) ON DELETE SET NULL,
  code          TEXT NOT NULL UNIQUE,
  title         TEXT NOT NULL,
  description   TEXT,
  starts_at     TEXT NOT NULL,
  doors_at      TEXT,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','on_sale','closed','cancelled')),
  max_per_order INTEGER NOT NULL DEFAULT 10,
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX ticket_events_org ON ticket_events(org_id, starts_at);
-- Price tiers; price_cents is what the organization receives per ticket.
CREATE TABLE ticket_tiers (
  id               TEXT PRIMARY KEY,
  ticket_event_id  TEXT NOT NULL REFERENCES ticket_events(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  price_cents      INTEGER NOT NULL CHECK (price_cents >= 0),
  color            TEXT NOT NULL DEFAULT '#2f6fde',
  sort             INTEGER NOT NULL DEFAULT 0
);
-- Which tier each section sells at (sections left out aren't on sale), and per-seat overrides.
CREATE TABLE ticket_section_tiers (
  ticket_event_id  TEXT NOT NULL REFERENCES ticket_events(id) ON DELETE CASCADE,
  section_id       TEXT NOT NULL REFERENCES venue_sections(id) ON DELETE CASCADE,
  tier_id          TEXT NOT NULL REFERENCES ticket_tiers(id) ON DELETE CASCADE,
  PRIMARY KEY (ticket_event_id, section_id)
);
CREATE TABLE ticket_seat_tiers (
  ticket_event_id  TEXT NOT NULL REFERENCES ticket_events(id) ON DELETE CASCADE,
  seat_id          TEXT NOT NULL REFERENCES venue_seats(id) ON DELETE CASCADE,
  tier_id          TEXT REFERENCES ticket_tiers(id) ON DELETE CASCADE,
  PRIMARY KEY (ticket_event_id, seat_id)
);
-- An order: what a buyer (signed in or a guest) asked for. Seats are held until hold_until;
-- the amounts are what the organization receives (price) and what the buyer pays (charged).
CREATE TABLE ticket_orders (
  id                TEXT PRIMARY KEY,
  ticket_event_id   TEXT NOT NULL REFERENCES ticket_events(id) ON DELETE CASCADE,
  buyer_user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  buyer_name        TEXT NOT NULL,
  buyer_email       TEXT NOT NULL,
  access_hash       TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','cancelled','refunded')),
  price_cents       INTEGER NOT NULL,
  charged_cents     INTEGER NOT NULL,
  platform_cents    INTEGER NOT NULL DEFAULT 0,
  processing_cents  INTEGER NOT NULL DEFAULT 0,
  fee_percent       REAL,
  method            TEXT,
  checkout_id       TEXT,
  hold_until        TEXT NOT NULL,
  paid_at           TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX ticket_orders_event ON ticket_orders(ticket_event_id, status);
CREATE INDEX ticket_orders_buyer ON ticket_orders(buyer_user_id);
CREATE INDEX ticket_orders_email ON ticket_orders(lower(buyer_email));
-- One row per admission. A reserved seat can be held or sold once per event (the partial unique
-- index makes two buyers racing for a seat impossible); general admission counts against capacity.
CREATE TABLE ticket_items (
  id               TEXT PRIMARY KEY,
  order_id         TEXT NOT NULL REFERENCES ticket_orders(id) ON DELETE CASCADE,
  ticket_event_id  TEXT NOT NULL REFERENCES ticket_events(id) ON DELETE CASCADE,
  section_id       TEXT NOT NULL REFERENCES venue_sections(id) ON DELETE RESTRICT,
  seat_id          TEXT REFERENCES venue_seats(id) ON DELETE RESTRICT,
  tier_id          TEXT REFERENCES ticket_tiers(id) ON DELETE SET NULL,
  tier_name        TEXT NOT NULL,
  label            TEXT NOT NULL,
  price_cents      INTEGER NOT NULL,
  charged_cents    INTEGER NOT NULL,
  status           TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held','sold','released','refunded')),
  created_at       TEXT NOT NULL
);
CREATE UNIQUE INDEX ticket_items_seat ON ticket_items(ticket_event_id, seat_id) WHERE seat_id IS NOT NULL AND status IN ('held','sold');
CREATE INDEX ticket_items_section ON ticket_items(ticket_event_id, section_id, status);
CREATE INDEX ticket_items_order ON ticket_items(order_id)
`
	},
	{
		version: 18,
		name: 'issued_tickets',
		sql: /* sql */ `
-- A sold ticket's QR code is an HMAC of its id and a random nonce (so it can be shown again and
-- reissued); only its SHA-256 is stored and looked up at the gate.
ALTER TABLE ticket_items ADD COLUMN qr_nonce TEXT;
ALTER TABLE ticket_items ADD COLUMN qr_hash TEXT;
ALTER TABLE ticket_items ADD COLUMN issued_at TEXT;
ALTER TABLE ticket_items ADD COLUMN checked_in_at TEXT;
ALTER TABLE ticket_items ADD COLUMN checked_in_by TEXT REFERENCES users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX ticket_items_qr ON ticket_items(qr_hash) WHERE qr_hash IS NOT NULL;
-- The language tickets are emailed in, and when they last went out.
ALTER TABLE ticket_orders ADD COLUMN locale TEXT;
ALTER TABLE ticket_orders ADD COLUMN emailed_at TEXT;
-- Server secrets generated on first use, for development and servers without one set in the environment.
CREATE TABLE app_secrets (
  name        TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  created_at  TEXT NOT NULL
)
`
	},
	{
		version: 19,
		name: 'ticket_scans',
		sql: /* sql */ `
-- Where a ticket was checked in (a gate name the scanner picks, optional).
ALTER TABLE ticket_items ADD COLUMN checked_in_gate TEXT;
-- Every scan at the gate, admitted or not, for the event's staff to look back on.
CREATE TABLE ticket_scans (
  id               TEXT PRIMARY KEY,
  ticket_event_id  TEXT NOT NULL REFERENCES ticket_events(id) ON DELETE CASCADE,
  item_id          TEXT REFERENCES ticket_items(id) ON DELETE SET NULL,
  result           TEXT NOT NULL,
  gate             TEXT,
  scanned_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at       TEXT NOT NULL
);
CREATE INDEX ticket_scans_event ON ticket_scans(ticket_event_id, created_at)
`
	},
	{
		version: 20,
		name: 'admission_and_parking',
		sql: /* sql */ `
-- A ticket type's kind: seating (priced by section on the chart), admission (general admission sold
-- by count, no chart needed) or parking (a pass per vehicle, one type per lot). capacity caps how
-- many of an admission or parking type sell; for parking it's the lot's spaces.
ALTER TABLE ticket_tiers ADD COLUMN kind TEXT NOT NULL DEFAULT 'seating' CHECK (kind IN ('seating','admission','parking'));
ALTER TABLE ticket_tiers ADD COLUMN capacity INTEGER;
ALTER TABLE ticket_tiers ADD COLUMN description TEXT;
-- An optional cap on all general admission at the event (e.g. the gym holds 300 whatever the ticket type).
ALTER TABLE ticket_events ADD COLUMN admission_capacity INTEGER;
-- Admission and parking items have no section or seat.
ALTER TABLE ticket_items ALTER COLUMN section_id DROP NOT NULL;
ALTER TABLE ticket_items ADD COLUMN kind TEXT NOT NULL DEFAULT 'admission' CHECK (kind IN ('admission','parking'));
CREATE INDEX ticket_items_tier ON ticket_items(tier_id, status)
`
	},
	{
		version: 21,
		name: 'org_player_registration',
		sql: /* sql */ `
-- An organization's per-player registration fee: paid once, it covers a player on any team in the
-- organization's leagues until player_fee_until. When it lapses the player owes it again.
ALTER TABLE organizations ADD COLUMN player_fee_cents INTEGER;
ALTER TABLE organizations ADD COLUMN player_fee_until TEXT;
-- For an organization's player registration charge: the date paying it keeps a player covered until.
ALTER TABLE charges ADD COLUMN covers_until TEXT;
CREATE INDEX charges_org_registration ON charges(org_id, covers_until) WHERE kind = 'registration' AND division_id IS NULL
`
	},
	{
		version: 22,
		name: 'payouts',
		sql: /* sql */ `
-- Where an organization, club or team gets paid: its Stripe Connect (Express) account. Stripe
-- verifies the person and the bank account; we keep what Stripe last told us about it.
CREATE TABLE payout_accounts (
  payee_kind         TEXT NOT NULL CHECK (payee_kind IN ('org','club','team')),
  payee_id           TEXT NOT NULL,
  stripe_account_id  TEXT NOT NULL UNIQUE,
  details_submitted  INTEGER NOT NULL DEFAULT 0,
  transfers_active   INTEGER NOT NULL DEFAULT 0,
  payouts_enabled    INTEGER NOT NULL DEFAULT 0,
  currently_due      TEXT,
  disabled_reason    TEXT,
  created_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  PRIMARY KEY (payee_kind, payee_id)
);
-- What each card payment owes the team or organization that asked for it (the price, never our fee
-- or card processing), and where it went. held: waiting for the payee to connect (or for the event,
-- for tickets); sent: transferred; failed: Stripe refused (retried hourly); reversed: refunded.
CREATE TABLE payout_transfers (
  id                  TEXT PRIMARY KEY,
  source_kind         TEXT NOT NULL CHECK (source_kind IN ('payment','ticket_order')),
  source_id           TEXT NOT NULL,
  payee_kind          TEXT NOT NULL CHECK (payee_kind IN ('org','team')),
  payee_id            TEXT NOT NULL,
  title               TEXT NOT NULL,
  amount_cents        INTEGER NOT NULL,
  checkout_id         TEXT,
  stripe_charge_id    TEXT,
  status              TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held','sent','failed','reversed')),
  hold_until          TEXT,
  recipient_kind      TEXT,
  recipient_id        TEXT,
  stripe_transfer_id  TEXT,
  reversed_cents      INTEGER NOT NULL DEFAULT 0,
  error               TEXT,
  attempts            INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL,
  sent_at             TEXT,
  UNIQUE (source_kind, source_id)
);
CREATE INDEX payout_transfers_payee ON payout_transfers(payee_kind, payee_id, status);
CREATE INDEX payout_transfers_open ON payout_transfers(status) WHERE status IN ('held','failed');
CREATE INDEX payout_transfers_charge ON payout_transfers(stripe_charge_id)
`
	},
	{
		version: 23,
		name: 'keep_money_records',
		sql: /* sql */ `
-- Payment lines are money records: removing a household (a family merged into another, or the
-- last guardian deleting their account) must never delete them with it.
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_household_id_fkey;
ALTER TABLE payments ADD CONSTRAINT payments_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE SET NULL
;
-- A card payment given back.
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check CHECK (status IN ('due','paid','waived','refunded'))
`
	},
	{
		version: 24,
		name: 'rsvp_reminders',
		sql: /* sql */ `
-- One reminder per player per event, for families who haven't answered a day ahead.
CREATE TABLE rsvp_reminders (
  event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  sent_at    TEXT NOT NULL,
  PRIMARY KEY (event_id, player_id)
)
`
	},
	{
		version: 25,
		name: 'keep_signed_forms',
		sql: /* sql */ `
-- Signed waivers are records: deleting a form with answers archives it, and deleting a player
-- keeps their signed forms under the name they were signed for.
ALTER TABLE forms ADD COLUMN archived_at TEXT;
ALTER TABLE form_responses ADD COLUMN player_name TEXT;
UPDATE form_responses SET player_name = (SELECT TRIM(p.first_name || ' ' || COALESCE(p.last_name, '')) FROM players p WHERE p.id = form_responses.player_id);
ALTER TABLE form_responses ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE form_responses DROP CONSTRAINT IF EXISTS form_responses_player_id_fkey;
ALTER TABLE form_responses ADD CONSTRAINT form_responses_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE SET NULL
`
	},
	{
		version: 26,
		name: 'public_clips_setting',
		sql: /* sql */ `
-- Clips of a team's games show other families' kids: posting one publicly is off until the coach turns it on.
ALTER TABLE teams ADD COLUMN public_clips INTEGER NOT NULL DEFAULT 0
`
	},
	{
		version: 27,
		name: 'operator_tools',
		sql: /* sql */ `
-- Somos Sports staff and what each can do (OPS_EMAILS still lets someone in, as an admin, to bootstrap).
CREATE TABLE ops_staff (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('support','moderator','finance','admin')),
  added_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);
-- Everything people change in the app, and everything staff do. No foreign keys: the record
-- outlives the accounts in it. subject_id is whose history it also shows on (a refunded family,
-- a suspended coach); target_kind/target_id is what it was done to (a team, an organization).
CREATE TABLE audit_log (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id     TEXT,
  actor_name   TEXT,
  staff        INTEGER NOT NULL DEFAULT 0,
  action       TEXT NOT NULL,
  target_kind  TEXT,
  target_id    TEXT,
  subject_id   TEXT,
  detail       TEXT,
  status       INTEGER,
  ip           TEXT,
  client       TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX audit_actor ON audit_log(actor_id, id);
CREATE INDEX audit_subject ON audit_log(subject_id, id);
CREATE INDEX audit_target ON audit_log(target_kind, target_id, id);
CREATE INDEX audit_staff ON audit_log(staff, id);
-- Reports about anyone or anything (messages keep their own reports, reviewed by the team first).
CREATE TABLE reports (
  id            TEXT PRIMARY KEY,
  target_kind   TEXT NOT NULL CHECK (target_kind IN ('user','team','club','org','post','clip','ticket_event')),
  target_id     TEXT NOT NULL,
  target_label  TEXT NOT NULL,
  subject_id    TEXT,
  category      TEXT NOT NULL CHECK (category IN ('abuse','child_safety','fraud','spam','impersonation','other')),
  reason        TEXT NOT NULL,
  reporter_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  resolved_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at   TEXT,
  resolution    TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX reports_open ON reports(status, created_at);
CREATE INDEX reports_target ON reports(target_kind, target_id);
CREATE INDEX reports_subject ON reports(subject_id);
ALTER TABLE message_reports ADD COLUMN category TEXT NOT NULL DEFAULT 'other';
ALTER TABLE message_reports ADD COLUMN resolution TEXT;
ALTER TABLE message_reports ADD COLUMN resolved_at TEXT;
-- Suspended: no chat and no joining teams until then (paying what's owed still works).
-- Banned: signed out and can't sign back in.
ALTER TABLE users ADD COLUMN suspended_until TEXT;
ALTER TABLE users ADD COLUMN suspended_reason TEXT;
ALTER TABLE users ADD COLUMN banned_at TEXT;
ALTER TABLE users ADD COLUMN banned_reason TEXT;
-- Trust for whoever collects money. watch: staff are keeping an eye on it. frozen: payouts are
-- held and nobody can pay it (tickets, dues, registration) until staff unfreeze it.
ALTER TABLE organizations ADD COLUMN trust TEXT NOT NULL DEFAULT 'normal' CHECK (trust IN ('normal','watch','frozen'));
ALTER TABLE organizations ADD COLUMN trust_note TEXT;
ALTER TABLE organizations ADD COLUMN verified_at TEXT;
ALTER TABLE teams ADD COLUMN trust TEXT NOT NULL DEFAULT 'normal' CHECK (trust IN ('normal','watch','frozen'));
ALTER TABLE teams ADD COLUMN trust_note TEXT;
ALTER TABLE teams ADD COLUMN verified_at TEXT;
-- Card disputes (chargebacks) from Stripe, with what they're about.
CREATE TABLE disputes (
  id                TEXT PRIMARY KEY,
  stripe_charge_id  TEXT,
  amount_cents      INTEGER NOT NULL,
  reason            TEXT,
  status            TEXT NOT NULL,
  evidence_due_by   TEXT,
  source_kind       TEXT,
  source_id         TEXT,
  payee_kind        TEXT,
  payee_id          TEXT,
  note              TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX disputes_status ON disputes(status, evidence_due_by);
-- Every email we send (subject only, never the body), to answer "I never got it".
CREATE TABLE email_log (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  to_email    TEXT NOT NULL,
  subject     TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('sent','failed','logged')),
  error       TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX email_log_to ON email_log(lower(to_email), id);
CREATE INDEX email_log_status ON email_log(status, id)
`
	},
	{
		version: 28,
		name: 'needs_reminders',
		sql: /* sql */ `
-- What's waiting under "Needs you", per person: when it first showed up and when we last reminded them.
CREATE TABLE needs_reminders (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL,
  first_seen  TEXT NOT NULL,
  last_sent   TEXT,
  sends       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, item_id)
)
`
	},
	{
		version: 29,
		name: 'app_icon',
		sql: /* sql */ `
-- The app icon someone picked; the apps switch to it and the web uses it as the favicon.
ALTER TABLE users ADD COLUMN app_icon TEXT NOT NULL DEFAULT 'classic'
`
	},
	{
		version: 30,
		name: 'supply_requests',
		sql: /* sql */ `
-- Wristbands, badges, cards and lanyards an organization asks Somos Sports to order for a ticketed
-- event. Staff quote and order them by hand (ops/supplies) and bill from payouts or by invoice.
CREATE TABLE supply_requests (
  id               TEXT PRIMARY KEY,
  ticket_event_id  TEXT NOT NULL REFERENCES ticket_events(id) ON DELETE CASCADE,
  org_id           TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  requested_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind             TEXT NOT NULL CHECK (kind IN ('wristband','badge','card','lanyard')),
  material         TEXT NOT NULL,
  nfc              INTEGER NOT NULL DEFAULT 0,
  quantity         INTEGER NOT NULL,
  need_by          TEXT NOT NULL,
  design           TEXT NOT NULL,
  ship_name        TEXT NOT NULL,
  ship_address     TEXT NOT NULL,
  contact_name     TEXT NOT NULL,
  contact_email    TEXT NOT NULL,
  contact_phone    TEXT NOT NULL,
  billing          TEXT NOT NULL CHECK (billing IN ('payout','invoice')),
  notes            TEXT,
  -- The event as it was when they asked: title, date, venue, tickets sold, capacity.
  event_snapshot   TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','quoted','ordered','shipped','done','cancelled')),
  staff_note       TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX supply_requests_event ON supply_requests(ticket_event_id, created_at);
CREATE INDEX supply_requests_status ON supply_requests(status, created_at)
`
	},
	{
		version: 31,
		name: 'sealed_signatures',
		sql: /* sql */ `
-- Signed forms are sealed records. Signing again adds a new record (the old one is kept, marked
-- superseded) instead of overwriting it. Each record keeps exactly what the signer saw and did
-- (\`sealed\`, canonical JSON), and its hash chains to the record before it, so editing or
-- deleting one breaks the chain. A public timestamp authority signs each hash (RFC 3161).
-- Rows signed before this have no seal.
ALTER TABLE form_responses DROP CONSTRAINT IF EXISTS form_responses_form_id_player_id_key;
ALTER TABLE form_responses ADD COLUMN superseded_at TEXT;
ALTER TABLE form_responses ADD COLUMN consent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE form_responses ADD COLUMN ip TEXT;
ALTER TABLE form_responses ADD COLUMN user_agent TEXT;
ALTER TABLE form_responses ADD COLUMN seq INTEGER;
ALTER TABLE form_responses ADD COLUMN sealed TEXT;
ALTER TABLE form_responses ADD COLUMN prev_hash TEXT;
ALTER TABLE form_responses ADD COLUMN record_hash TEXT;
ALTER TABLE form_responses ADD COLUMN tsa_token TEXT;
ALTER TABLE form_responses ADD COLUMN tsa_url TEXT;
ALTER TABLE form_responses ADD COLUMN tsa_time TEXT;
ALTER TABLE form_responses ADD COLUMN tsa_authority TEXT;
ALTER TABLE form_responses ADD COLUMN tsa_tries INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX form_responses_current ON form_responses(form_id, player_id) WHERE superseded_at IS NULL;
CREATE UNIQUE INDEX form_responses_seq ON form_responses(seq);
CREATE INDEX form_responses_untimed ON form_responses(tsa_tries) WHERE record_hash IS NOT NULL AND tsa_token IS NULL;
-- The end of the chain: one row, locked while a record is added.
CREATE TABLE seal_heads (
  name  TEXT PRIMARY KEY,
  seq   INTEGER NOT NULL,
  hash  TEXT NOT NULL
);
INSERT INTO seal_heads (name, seq, hash) VALUES ('forms', 0, '0000000000000000000000000000000000000000000000000000000000000000');
-- A form's text can change until someone signs it; the version goes up with each edit.
ALTER TABLE forms ADD COLUMN version INTEGER NOT NULL DEFAULT 1
`
	},
	{
		version: 32,
		name: 'report_streams',
		sql: /* sql */ `
-- Game livestreams (and their recordings) can be reported too.
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_target_kind_check;
ALTER TABLE reports ADD CONSTRAINT reports_target_kind_check CHECK (target_kind IN ('user','team','club','org','post','clip','ticket_event','stream'))
`
	}
];
