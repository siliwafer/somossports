# Somos Sports API (v1)

One REST API serves the web app, the iOS app and the Android app. JSON in and out, camelCase,
timestamps in ISO 8601 UTC. Shapes are defined in [`web/src/lib/types.ts`](../web/src/lib/types.ts)
and mirrored in `ios/SomosSports/Core/Models.swift` and `android/.../data/Models.kt`.

**Auth.** `POST /auth/login` or `/auth/signup` returns `{ token, user }`. Native apps send
`Authorization: Bearer <token>` and `x-client: ios|android`; the web app gets an httpOnly cookie.

**Errors.** `{ "error": { "code": "forbidden", "message": "…" } }` with a 4xx/5xx status.

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/signup` | `{ name, email, password, householdName?, inviteCode? }`. Household invite → joins that household. |
| POST | `/auth/login` | `{ email, password }` |
| POST | `/auth/logout` | |
| GET / PATCH | `/me` | `{ user, clubs }`. PATCH: `name`, `phone`, `notifyChanges`, `notifyChat`, `notifyReminders` |
| GET | `/household` | guardians + players (age, tier, colour, teams, login) |
| POST | `/household/players` | `{ firstName, lastName?, birthdate: YYYY-MM-DD, color? }` (guardians) |
| PATCH / DELETE | `/household/players/:id` | |
| POST / DELETE | `/household/players/:id/login` | `{ email, password, parentalConsent? }`. Under 13 needs consent; login is restricted. |
| GET | `/household/players/:id/activity` | a teen's recent RSVPs and messages, for guardians |
| POST | `/household/invites` | co-guardian code (14 days) |
| GET | `/invites/:code` | public preview |
| POST | `/invites/accept` | `{ code, playerIds? }`: team family / team staff / household |
| GET / POST | `/teams` | POST: `{ name, sport, season, ageGroup?, clubId?, role? }`. Creator becomes coach; 3 channels + invite codes are created. |
| GET / PATCH | `/teams/:id` | roster, staff, invite codes (managers only) |
| POST | `/teams/:id/events` | create event (coach / manager / club scheduler) |
| POST | `/teams/:id/invites` | `{ kind: family\|staff }`: rotate code |
| PATCH / DELETE | `/teams/:id/roster/:playerId` | jersey/position; families may remove their own kid |
| GET | `/events?scope=all\|household\|player\|team\|mine&scopeId&from&to` | with `displayTitle`, the user's kids + RSVPs, `conflicts`, `drivers` |
| GET / PATCH / DELETE | `/events/:id` | detail adds roster RSVPs, counts, rides, attendance (staff) |
| POST | `/events/:id/cancel` | `{ reason?, weather? }`. Always notifies. |
| POST | `/events/:id/restore` | |
| PUT | `/events/:id/rsvps/:playerId` | `{ status: yes\|no\|maybe, note? }` |
| PUT | `/events/:id/attendance` | `{ marks: [{ playerId, present }] }` (staff) |
| POST | `/events/:id/rides` | `{ direction: to\|from\|both, seats, note?, playerIds? }` (adults) |
| DELETE | `/rides/:id` | driver cancels; riders' families notified |
| POST / DELETE | `/rides/:id/passengers[/:playerId]` | book / free a seat |
| GET | `/channels` | team, parents, announcements, direct; unread counts |
| POST | `/channels/direct` | `{ userIds }`. Guardians of any minor are added automatically. |
| GET | `/channels/:id` | |
| GET / POST | `/channels/:id/messages` | `?after=seq` to poll, `?before=seq` to page back |
| POST | `/channels/:id/read` | `{ seq }` |
| GET | `/channels/:id/stream` | Server-sent events (`event: message`) |
| GET | `/contacts` | people on shared teams who can be messaged |
| GET / POST | `/calendar/feeds` | `{ scope: household\|player\|team\|mine, scopeId? }` → webcal/https/Google/Outlook URLs |
| PATCH / DELETE | `/calendar/feeds/:id` | `{ name?, alarmMinutes? }` |
| POST | `/calendar/feeds/:id/rotate` | new secret link |
| GET | `/calendar/events?scope&scopeId` | events for Instant sync (EventKit / CalendarContract) |
| GET | `/cal/:token.ics` | **public** iCalendar feed (outside `/api/v1`) |
| GET | `/notifications` · POST `/notifications/read` | `{ ids? }` |
| POST / DELETE | `/devices` | Push token registration `{ token, platform: "ios" \| "android", environment?: "production" \| "sandbox" }`. Tied to the current session: signing out stops pushes to that device. Apps re-register on every launch. |
| GET / POST | `/clubs` · GET `/clubs/:id` · POST `/clubs/:id/roles` | club overview; owner assigns director / registrar / treasurer / scheduler |

## Accounts and safety

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/auth/verification` | user | Re-send the email-verification link. |
| POST | `/auth/verify` | public | `{ token }` from the emailed link. |
| POST | `/auth/forgot` | public | `{ email }`. Always `{ ok: true }`, whether or not the account exists. |
| GET | `/auth/reset?token=` | public | `{ valid }`: is a reset link still usable? |
| POST | `/auth/reset` | public | `{ token, password }`. Signs out every device. |
| POST | `/me/password` | user | `{ current, password }`. Signs out other devices. |
| GET | `/me/export` | user | JSON download of everything held about the account (and a guardian's children). |
| POST | `/me/delete` | user | `{ password }`. Permanent. The last guardian takes the household with them. |
| GET | `/consent/{token}` | public | What the parental-consent page shows. |
| POST | `/consent/confirm` | public | `{ token }`: creates the under-13 login. |
| POST | `/consent/revoke` | public | `{ token }` from the confirmation email: deletes the child's login. |
| GET | `/health` | public | `{ ok, db }` for the load balancer. |

`POST /household/players/{id}/login` for an under-13 player no longer creates the login: it
emails the guardian (whose own email must be verified) and returns the player with
`consentPending: true`. `User` now includes `emailVerified`.

Rate-limited requests get `429 { error: { code: "rate_limited" } }` with a `Retry-After`
header. A body over 64 KB gets `413`.

## Rules the server enforces

- **Ages.** Under 13: parent-managed, or a restricted login after verifiable parental consent
  (schedule only, no messaging, no RSVPs). 13–17: own login, team chat, RSVPs; guardians can
  see their activity and they are not in parents-only channels. 18+: acts as a guardian.
- **Safeguarding.** No adult can privately message a minor. When a direct conversation
  includes a minor and any adult who isn't their guardian, all of that minor's guardians
  are added. This is re-checked on every message, so a guardian who joins the household later
  is copied too.
- **Roles.** Coach/manager: their teams. Club owner/director/scheduler: every club team's
  schedule. Guardians: their household's kids. Announcements: staff post only.
- **Notifications.** Event created/changed/cancelled, weather cancellations, rides. Cancellations
  and weather ignore mute settings.
