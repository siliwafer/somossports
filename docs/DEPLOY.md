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
| `EMAIL_FROM` | `TeamLedger <no-reply@yourdomain.com>` | Must be on a domain verified in Resend. |
| `EMAIL_REPLY_TO` | `support@yourdomain.com` | Optional. |

Migrations run automatically when the service starts (under a Postgres advisory lock, so
it's safe with several replicas). There is no separate migrate step.

## 3. Push notifications

The server sends through Apple (APNs) and Google (FCM) directly; no other service is
involved. Without credentials, pushes are written to the log instead.

**iOS (APNs)**

1. In the Apple Developer portal, register the App ID `app.teamledger.ios` with the **Push
   Notifications** capability.
2. **Keys → +**, tick **Apple Push Notifications service (APNs)**, download the `.p8` file
   (you can only download it once) and note its **Key ID**.
3. Set `APNS_KEY` (the file's contents), `APNS_KEY_ID`, `APNS_TEAM_ID` (top right of the
   developer portal) and, if you change the bundle id, `APNS_TOPIC`.

One key works for both Xcode (sandbox) and TestFlight/App Store (production) builds: the app
tells the server which kind of token it has.

**Android (FCM)**

1. In the [Firebase console](https://console.firebase.google.com), create a project and add
   an Android app with package `app.teamledger.android`.
2. Download `google-services.json` into `android/app/` and rebuild. Without the file the app
   still builds, just without push.
3. **Project settings → Service accounts → Generate new private key**, and set
   `FCM_SERVICE_ACCOUNT` to that JSON (or its base64).

Tokens that Apple or Google report as dead are deleted automatically. Temporary failures
retry with backoff (30 s, 2 min, 8 min, 32 min). A device's registration ends when its
session does, so signing out, or a password reset, stops pushes to it.

## 4. Domain

**Settings → Networking → Custom Domain**, then add the CNAME Railway shows you at your DNS
provider. Railway issues the TLS certificate. Use the same address in `PUBLIC_BASE_URL`
and `ORIGIN`.

Calendar subscriptions (`webcal://…/cal/<token>.ics`) embed this address, so pick the final
domain before families start subscribing.

## 5. Point the apps at it

- **iOS:** set `TLDefaultServerURL` in `ios/TeamLedger/Resources/Info.plist` to your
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
pg_dump "$DATABASE_URL" --format=custom --file=teamledger-$(date +%F).dump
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
- [ ] Push credentials set (`APNS_*`, `FCM_SERVICE_ACCOUNT`) and `google-services.json` in
      the Android build. Send yourself a chat message and a schedule change on a real
      iPhone and Android phone to check.
