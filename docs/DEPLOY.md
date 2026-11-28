# Deploying to Railway

The `web/` folder is one Node service: the REST API for the iOS and Android apps, the web
app, the calendar feeds and the push worker. It needs a Postgres database and an email
provider.

## 1. Create the project

1. In Railway, **New Project → Deploy from GitHub repo** and pick this repository.
2. Open the new service → **Settings → Source → Root Directory** and set it to `web`.
   Railway then reads [`web/railway.json`](../web/railway.json): it builds with
   `npm run build`, starts with `node build`, and waits for `GET /api/v1/health` to
   return 200 before switching traffic.
3. **New → Database → PostgreSQL** in the same project.

## 2. Service variables

On the web service → **Variables**:

| Variable | Value | Why |
|---|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` | Reference to the Postgres service (private network). |
| `NODE_ENV` | `production` | Secure cookies, HSTS, refuses to start without a database or email. |
| `PUBLIC_BASE_URL` | `https://app.yourdomain.com` | Used in emailed links and calendar feed URLs. |
| `ORIGIN` | `https://app.yourdomain.com` | SvelteKit needs the public URL behind Railway's proxy. |
| `ADDRESS_HEADER` | `X-Forwarded-For` | Real client IPs for rate limiting… |
| `XFF_DEPTH` | `1` | …taking the address Railway's edge added. |
| `RESEND_API_KEY` | from [resend.com](https://resend.com) | Verification, password reset and consent emails. |
| `EMAIL_FROM` | `Somos Sports <no-reply@yourdomain.com>` | Must be on a domain verified in Resend. |
| `EMAIL_REPLY_TO` | `support@yourdomain.com` | Optional. |

Migrations run automatically when the service starts (under a Postgres advisory lock, so
it's safe with several replicas). There is no separate migrate step.

## 3. Push notifications

The server sends through Apple (APNs) and Google (FCM) directly; no other service is
involved. Without credentials, pushes are written to the log instead.

**iOS (APNs)**

1. In the Apple Developer portal, register the App ID `com.siliwafer.somossports` with the **Push
   Notifications** capability.
2. **Keys → +**, tick **Apple Push Notifications service (APNs)**, download the `.p8` file
   (you can only download it once) and note its **Key ID**.
3. Set `APNS_KEY` (the file's contents), `APNS_KEY_ID`, `APNS_TEAM_ID` (top right of the
   developer portal) and, if you change the bundle id, `APNS_TOPIC`.

One key works for both Xcode (sandbox) and TestFlight/App Store (production) builds: the app
tells the server which kind of token it has.

**Android (FCM)**

1. In the [Firebase console](https://console.firebase.google.com), create a project and add
   an Android app with package `com.siliwafer.somossports`.
2. Download `google-services.json` into `android/app/` and rebuild. Without the file the app
   still builds, just without push.
3. **Project settings → Service accounts → Generate new private key**, and set
   `FCM_SERVICE_ACCOUNT` to that JSON (or its base64).

Tokens that Apple or Google report as dead are deleted automatically. Temporary failures
retry with backoff (30 s, 2 min, 8 min, 32 min). A device's registration ends when its
session does, so signing out, or a password reset, stops pushes to it.

## 3b. Payments and payouts (Stripe)

Families, teams and ticket buyers pay by card through Stripe Checkout, into the Somos Sports
Stripe account. What each team, club or organization is owed (its price, never our fee or
card processing) is then sent to its own **Stripe Connect Express** account. Stripe verifies
the person and their bank account; we never collect or store any of it. See
`web/src/lib/server/payouts.ts`.

**In the Stripe dashboard (once):**

1. **Connect → Get started.** Choose the platform/marketplace model with **Express**
   accounts. Fill in the platform profile and branding (name, icon, color), which people see
   on Stripe's sign-up pages.
2. **Connect → Settings:** we are liable for connected accounts' negative balances (refunds
   or chargebacks after the money has gone out). Leave payouts on Stripe's default schedule;
   new accounts are created with weekly Monday payouts.
3. **Connect → Tax reporting:** turn on 1099 filing for connected accounts. As the platform
   we're responsible for issuing them; Stripe files and delivers them.
4. **Developers → Webhooks:** two endpoints, both to `https://app.yourdomain.com/api/v1/stripe/webhook`:
   - *Your account:* `checkout.session.completed`, `checkout.session.expired`,
     `charge.refunded`. Its signing secret is `STRIPE_WEBHOOK_SECRET`.
   - *Connected accounts:* `account.updated`. Its signing secret is
     `STRIPE_CONNECT_WEBHOOK_SECRET`.

| Variable | Value | Why |
|---|---|---|
| `STRIPE_SECRET_KEY` | `sk_live_…` (`sk_test_…` on dev) | Card payments, Connect accounts, transfers. Without it, development servers use a pretend checkout and pretend payout accounts; production says payments aren't set up. |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | Verifies our account's events. |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | `whsec_…` | Verifies connected accounts' events. |
| `PLATFORM_FEE_PERCENT` | `3` | Our fee, added on top of the price. Per-organization and per-team overrides are set in the database (`fee_percent`). |

**How money moves:**

- A team's dues, costs and trip charges go to the team's account. If the team has none and
  its club has one, they go to the club. League fees, player registration and ticket sales
  go to the organization's.
- Until the payee connects, money waits. The first time money is waiting, its head coach,
  club owner or treasurer, or org admins are notified. When they connect, everything waiting
  goes out, and later payments go out as they're paid.
- Ticket money waits until the event starts, so a cancelled event can be refunded in full.
- Each transfer draws on its own card charge (`source_transaction`), so it goes out before
  the funds settle in our balance, and Stripe pays it out with them.
- Refund in the Stripe dashboard as usual. The `charge.refunded` webhook takes the payee's
  share back (a transfer reversal), or lowers what's still waiting.
- An hourly job sends anything that became sendable, retries failures (up to 8 times) and
  records any card payment that was missed since payouts were switched on. Card payments
  from before then are **not** paid out automatically, in case they were settled by hand: to
  include them, set `PAYOUTS_BACKFILL_SINCE` to the earliest date (ISO) to pay out. `/ops/payouts` (staff in `OPS_EMAILS`) lists
  what's still owed and what failed.

## 4. Domain

### App links (somossports.com)

Links to `https://somossports.com` (and `www.`) open in the apps: invites (`/join/CODE`) and
pages of the app (`/events/…`, `/teams/…`, `/chat/…` and so on; the list is `APP_PATHS` in
[`web/src/lib/server/applinks.ts`](../web/src/lib/server/applinks.ts)). The web service serves
the files the phones check, once somossports.com points at it:

- `/.well-known/apple-app-site-association` for iOS. Set `APPLE_TEAM_ID` if the app is signed
  by a team other than `383VYQFVTT`. The App ID needs the **Associated Domains** capability.
- `/.well-known/assetlinks.json` for Android. Set `ANDROID_CERT_SHA256` to the app-signing
  certificate's SHA-256 (Play Console → App integrity → App signing), comma-separating several.
  Without it Android shows a chooser instead of opening the app.


**Settings → Networking → Custom Domain**, then add the CNAME Railway shows you at your DNS
provider. Railway issues the TLS certificate. Use the same address in `PUBLIC_BASE_URL`
and `ORIGIN`.

Calendar subscriptions (`webcal://…/cal/<token>.ics`) embed this address, so pick the final
domain before families start subscribing.

## 5. Point the apps at it

- **iOS:** set `TLDefaultServerURL` in `ios/SomosSports/Resources/Info.plist` to your
  `https://` address for release builds. Remove `NSAllowsLocalNetworking` from release if
  you don't need it.
- **Android:** change `DEFAULT_SERVER_URL` in `android/app/build.gradle.kts` (a separate
  value for the `release` build type is the usual approach). Release builds should not
  permit cleartext: `network_security_config.xml` only allows it for `10.0.2.2` and
  `localhost`.

## 6. Backups

On the Postgres service → **Backups**: turn on scheduled backups (daily is a sensible
start) and check retention matches what the privacy policy says (it says 30 days). Before
risky changes, take a manual backup from the same tab. To keep your own copy as well:

```bash
pg_dump "$DATABASE_URL" --format=custom --file=somossports-$(date +%F).dump
```

## 7. Scaling

Everything that has to be shared between instances lives in Postgres, so you can raise
the replica count:

- **Rate limits** are counters in the `rate_limits` table.
- **Live chat** (server-sent events) uses Postgres `LISTEN/NOTIFY`, so a message sent
  through one instance reaches viewers connected to another.
- **The push queue** is claimed with `FOR UPDATE SKIP LOCKED`, so no push is sent twice.
- **Migrations** take an advisory lock.

`DATABASE_POOL_SIZE` (default 10) is per instance; keep replicas × pool size under the
Postgres connection limit.

## Checklist before real families use it

- [ ] Custom domain live over HTTPS; `PUBLIC_BASE_URL` and `ORIGIN` match it.
- [ ] Resend domain verified (SPF/DKIM). Send yourself a password reset to check.
- [ ] Scheduled Postgres backups on.
- [ ] Privacy policy and terms (`/privacy`, `/terms`) reviewed by a lawyer, with every
      `[bracketed]` placeholder filled in, then remove the "Draft" banner.
- [ ] COPPA: confirm with counsel that email-plus consent fits how you use children's data
      (it's only allowed when you don't disclose it). Under the amended COPPA Rule you
      also need a written information-security program and a data-retention policy.
- [ ] Don't run `npm run seed` against production: it refuses when `NODE_ENV=production`,
      and needs `SEED_RESET_DATABASE=yes` against any real database because it wipes it.
- [ ] Stripe live keys and both webhook secrets set; Connect set up as in 3b. Connect a
      team in test mode first, pay it with a test card, and check the transfer arrives.
- [ ] Push credentials set (`APNS_*`, `FCM_SERVICE_ACCOUNT`) and `google-services.json` in
      the Android build. Send yourself a chat message and a schedule change on a real
      iPhone and Android phone to check.
