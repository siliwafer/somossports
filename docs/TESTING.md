# Testing Somos Sports on this Mac

Everything runs on this Mac: the web app, the iPhone app in a simulator and the Android app in
an emulator, all talking to the same local server with demo data. Nothing is sent to real
email addresses or phones.

## Start

```bash
scripts/test-on-mac.sh
```

The first run takes a few minutes (it builds both apps). It starts:

| What | Where |
|---|---|
| Web app | http://localhost:5173 |
| Test tools | http://localhost:5173/dev |
| iPhone app | the "Somos Sports iPhone" simulator |
| Android app | the "SomosSports" emulator |

To start only some of them: `scripts/test-on-mac.sh web ios`.

## Test tools page

http://localhost:5173/dev is for testing only (it doesn't exist on a deployed server):

- **Demo accounts.** The password for all of them is `somossports-demo`.
- **Inbox.** Every email the app would have sent (confirm your email, reset password,
  parental consent), with a button to open its link. Restarting the server empties it.
- **Push notifications.** Which phones are registered and every push sent. Pushes also
  pop up for real in the iPhone simulator and the Android emulator.
- **Reset demo data.** Puts everything back as it started. Accounts testers created are
  deleted and everyone is signed out.

**Taking turns:** reset between testers, so everyone starts from the same data. The mobile
apps go back to the sign-in screen when you next switch to them.

## Demo accounts

All end in `@demo.somossports.com`:

| Sign in as | Who |
|---|---|
| `ana` | Parent of Mia (11), Leo (14) and Sofia (8) |
| `marco` | The other Rivera parent, in the same household |
| `leo` | Leo, 14, with his own login |
| `coach.dana` | Coach of Thunder U12G (Mia) and Sparks U9G (Sofia) |
| `coach.sam` | Coach of Harbor Hawks U14B (Leo) |
| `director` | Club director of Bayside Youth Sports |
| `wei`, `ngozi` | Parents on other teams |

On the sign-in screens of the debug apps and the local web app, the demo buttons fill these in.

**Testing with two people at once:** sign in as different people on different screens, for
example Coach Dana on the web and Ana on the iPhone, so one person's actions show up for the
other.

## What to try

Tick these off, and note anything that's confusing, not just what's broken.

**Family calendar** (as `ana`)
- [ ] The schedule shows all three kids, colour-coded, with overlapping games flagged.
- [ ] Filter by one kid, and by "My days".
- [ ] RSVP for Mia and Sofia. Leo answers his own, so check what you can do for him.
- [ ] Open a game: arrival time, address and map link, who's coming.
- [ ] Offer a ride, and book a seat in someone else's.

**Two parents** (`ana` and `marco` at the same time)
- [ ] An RSVP one parent makes shows for the other.
- [ ] Family page: invite another guardian, sign up with the invite link (use any made-up
      email, then confirm it from the test inbox).

**Coach** (`coach.dana`, with `ana` on a phone)
- [ ] Add a practice. Ana gets a push, and it shows on her schedule.
- [ ] Move a game's time, then cancel one. Ana gets pushes; tapping one opens the game.
- [ ] Take attendance.
- [ ] Post in the team chat and in Announcements. Ana gets a push; tapping it opens the chat.

**Chat safety**
- [ ] As `coach.sam`, message Leo directly: Ana and Marco are added to the conversation.
- [ ] Nobody can message Mia (under 13).
- [ ] As `leo`, there's no Parents channel.
- [ ] Only staff can post in Announcements.

**Kids' logins** (as `ana`, Family page)
- [ ] Give Mia (under 13) a login. Nothing is created until you open the consent email from
      the test inbox and confirm. Then sign in as Mia: schedule only, no chat or RSVPs.
- [ ] Revoke it from the link in the "consent confirmed" email.
- [ ] As a parent, view Leo's recent activity.

**Accounts**
- [ ] Create a new family account. A "confirm your email" banner appears until you open the
      link from the test inbox.
- [ ] "Forgot password?", then reset it from the inbox link. Other devices signed in as that
      person are signed out.
- [ ] Change your password in Settings.
- [ ] Download your data, then delete the account.

**Calendar sync**
- [ ] Web: Calendar sync page, copy a feed link.
- [ ] iPhone or Android: Settings → turn on instant sync and pick a calendar. Games appear in
      the phone's Calendar app, and a coach's change updates them.

**Club** (as `director`)
- [ ] See every team, coach and upcoming game.
- [ ] Give someone a club role.

## Reporting a problem

Write down:
- who you were signed in as
- which app (web, iPhone or Android)
- what you did
- what you expected
- what happened

A screenshot helps. If it might be server-related, include the time, so it can be matched
against the server log.

## Limits of testing on this Mac

- **Emails** are never really sent. Use the test inbox.
- **Pushes** reach the simulator and emulator through a local shortcut. Real phones need the
  Apple and Firebase setup in [DEPLOY.md](DEPLOY.md).
- **Other computers and phones** can't reach this server: it only listens on this Mac.
- **Demo buttons and the test tools** only exist in development builds.
