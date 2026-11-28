# Somos Sports

Youth-sports app built around the family household, from *Team App: Proposal & Build Plan*
(Nov 17, 2026). This repo is the **Phase 1 MVP**: households with several guardians and
players, team schedules, RSVPs, rides, attendance, team chat with safeguarding, and one-tap
calendar sync. Three clients share one API:

| Folder | What | Stack |
|---|---|---|
| [`web/`](web) | API server + web app | SvelteKit 3 / Svelte 5 (runes), Node 22+, Postgres |
| [`ios/`](ios) | iPhone / iPad app | SwiftUI, iOS 26+, Swift 6, EventKit |
| [`android/`](android) | Android app | Kotlin, Jetpack Compose, Material 3, CalendarContract |
| [`docs/API.md`](docs/API.md) | REST API + rules | |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Deploying to Railway | |
| [`docs/TESTING.md`](docs/TESTING.md) | Testing on this Mac: setup, demo accounts, what to try | |

## Run it

To test everything on a Mac (web, iPhone simulator, Android emulator) in one go, run
`scripts/test-on-mac.sh` and follow [`docs/TESTING.md`](docs/TESTING.md). For the web app only:

```bash
cd web && npm install && npm run seed && npm run dev
```

No database server needed locally: without `DATABASE_URL` the app runs an embedded Postgres
([PGlite](https://pglite.dev)) stored in `web/data/pglite`. Emails (verification, reset,
consent) are printed to the dev server log. To use a real Postgres, set `DATABASE_URL`
(see [`web/.env.example`](web/.env.example)); seeding it needs `SEED_RESET_DATABASE=yes`
because it wipes the database.

Open http://localhost:5173. Every demo account uses the password `somossports-demo`:
`ana@` and `marco@` (parents of Mia 11, Leo 14, Sofia 8), `leo@` (14-year-old with his own
login), `coach.dana@`, `coach.sam@`, `director@` (club director), `wei@`, `ngozi@`, all
`…@demo.somossports.com`.

```bash
cd web && npm test          # safeguarding, age rules, iCal, consent, password reset, rate limits
cd web && npm run check     # svelte-check / TypeScript
```

**iOS.** `cd ios && xcodegen generate && open SomosSports.xcodeproj`, then run on an iOS 26+
simulator. It talks to `http://localhost:5173` (change it from the login screen). In Debug,
the launch argument `-demoLogin ana` signs in automatically.

**Android.** Open `android/` in Android Studio (it sets up the SDK) and run. The emulator
reaches the dev server at `http://10.0.2.2:5173`. From the command line, with the Android SDK
installed and `sdk.dir` set in `android/local.properties`:

```bash
cd android && ./gradlew assembleDebug   # → app/build/outputs/apk/debug/app-debug.apk
```

Gradle downloads JDK 17 automatically if you don't have one (foojay toolchain resolver).

## What's in the MVP

- **Households.** Each guardian has their own login; invite a co-parent, step-parent or
  grandparent with a code. Kids are added once and join any number of teams. Players get
  logins by age: under 13 only after the parent confirms consent by email (restricted),
  13–17 linked to the household, 18+ full.
- **Schedule.** Games, practices, tournaments, events with arrival time, location and notes.
  A merged family calendar, colour-coded by kid, with overlaps flagged. Per-kid RSVPs,
  coach attendance, who's driving with seat booking. Coaches edit, cancel or weather-cancel,
  and families are notified.
- **Calendar sync.** Private `webcal://` feeds per household, kid, team or "my days": one
  tap for Apple Calendar, with links for Google and Outlook. Titles look like
  `Mia – Soccer vs. Eagles (Away)`, with address, arrival time and a reminder. Instant sync
  writes straight into the phone calendar (EventKit on iOS, CalendarContract on Android).
- **Chat.** Team chat, parents-only, announcements (staff post only) and direct messages.
  No private adult-to-minor messages: guardians are copied automatically.
- **Clubs.** Owner/director view of every team, coach and upcoming game; assign club roles.
- **Push notifications.** APNs and FCM, sent straight from the server. Tapping one opens the
  event or conversation, and schedule changes also re-sync the phone calendar in the background.
- **Accounts and safety.**
  - Email verification and password reset by one-time links. A reset or a password change signs out other devices.
  - Rate limits on sign-in, sign-up, emails, invites and messages.
  - Under-13 logins need parental consent by email (COPPA "email plus"), and the parent can revoke it.
  - "Download my data" (JSON export) and in-app account deletion.
  - Security headers and a CSP.
  - Draft privacy policy and terms at `/privacy` and `/terms`.
  - The Android session token is encrypted with a Keystore key.

## Not done yet

- **Push credentials.** Push works end to end through APNs and FCM
  (`web/src/lib/server/push.ts`), but needs your Apple key, a Firebase project and
  `android/app/google-services.json`: see [`docs/DEPLOY.md`](docs/DEPLOY.md). Until then pushes
  are logged.
- **Legal review.** `/privacy` and `/terms` are drafts with `[placeholders]`. Have counsel
  confirm the COPPA consent method fits, and write the information-security program and
  retention policy the amended COPPA Rule requires. See the checklist in
  [`docs/DEPLOY.md`](docs/DEPLOY.md).
- **Phase 2+ from the proposal.** Registration, payments (Stripe Connect, split payments),
  stats and rankings, game video. The club roles for registrar and treasurer already exist.
