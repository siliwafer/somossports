# Bringing data in (imports)

Coaches, club directors and organization admins start an import at **/import** (web), or
upload from **Me → Bring your data** in the iOS and Android apps. They upload anything they
have (spreadsheets, exports from other apps, PDFs, photos of paper forms), review what we read
out of it, and apply it. Anything we can't read waits for Somos Sports staff.

## What happens to an upload

1. **Spreadsheets and calendars are read for free.** CSV, TSV, Excel (.xlsx) and .ics files
   become a roster or a schedule when their column headings say so.
2. **Small, simple files go to Claude**, if `ANTHROPIC_API_KEY` is set. That means text up to
   30,000 characters, PDFs up to 3 MB and photos up to 4 MB. Claude classifies the file and reads
   out a roster, schedule or form. Before each call, the input is counted (that's free) and the
   worst-case cost is checked against the caps below. If a call would go over, the file waits
   for staff instead.
3. **Everything else waits.** When the customer taps *Send to the Somos Sports team*, every file
   not yet applied is queued and the addresses in `OPS_EMAILS` get an email.

## Linking imported families to accounts

Imports are for coaches (not team managers), club owners, directors and registrars, and organization admins.

When a roster is added, every player goes on the team straight away, each family's kids in a household of their own. Each family gets a link, `/link/CODE`:

- **No account yet:** the email invites them to sign up from the link. Signing up joins the kids' household, so the family is linked.
- **Signed up in the app without the link:** once they confirm their email, families waiting for that address link themselves. A kid with the same name and birthday as one of theirs becomes one kid, not two.
- **Already has an account:** they get a notification and a "Needs you" item. They confirm which imported kid is which of their own, or that a kid is new to the family. The two copies are merged: roster spot, jersey, RSVPs and forms.
- **Typed the code** into Join with an invite code: it links too, matching the obvious kids.

Coaches see each family's state on the team's **Imported families** page (`/teams/ID/families`), and "Needs you" lists families not invited yet. From that page they can add or fix an email, send or resend (at most every 10 minutes, 5 times in all), or share the link themselves.

The person the email went to can answer "these aren't my kids", which tells the coach to check the address.

## Settings (Railway variables)

| Variable | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | unset | Turns on automatic reading. Unset means no Claude calls at all. |
| `IMPORT_AI` | on | `off` stops automatic reading even with a key. |
| `IMPORT_AI_MODEL` | `claude-opus-5-5` | Any current model. `claude-haiku-5-5` is far cheaper. |
| `IMPORT_AI_MONTHLY_USD` | `5` | Hard cap on automatic reading per calendar month. |
| `IMPORT_AI_PER_IMPORT_USD` | `0.50` | Hard cap per import. |
| `OPS_EMAILS` | unset | Comma-separated staff logins that see **/ops/imports** and get emailed. |

Spend is recorded per call in the `ai_usage` table and shown at the top of /ops/imports.

## Processing a file yourself

In **/ops/imports/ID**, download a file, work it out however you like (by hand, or with Claude
in Claude Code), then paste the result into that file's *Post a result* box. The customer gets
a notification, then reviews and applies it. You can also apply it for them; it's applied as
the person who started the import.

A result is one of these JSON shapes:

```json
{ "kind": "roster", "rows": [
  { "firstName": "Ava", "lastName": "Lopez", "birthdate": "2014-04-02", "jersey": "7", "position": null,
    "guardianName": "Maria Lopez", "guardianEmail": "maria@example.com", "guardianPhone": "555-0100" }
] }
```

```json
{ "kind": "schedule", "events": [
  { "type": "game", "title": null, "opponent": "Eagles", "homeAway": "away", "date": "2026-09-06",
    "start": "09:00", "end": "10:30", "locationName": "Central Park", "address": null, "notes": null }
] }
```

```json
{ "kind": "form", "form": { "title": "Medical information", "body": "Waiver or policy text…",
  "fields": [ { "label": "Allergies", "type": "longtext", "required": false } ] } }
```

- `type` is one of game, practice, tournament, expo or event.
- Dates are `YYYY-MM-DD` and times `HH:MM` (24-hour), in the team's local time.
- Form field types are text, longtext, yesno or date.
- Use `null` for anything unknown.
- Rows can be added (or warnings, as `"warnings": ["…"]`).

Applying a roster:
- **Families new to Somos Sports:** each family gets its own household with the kids in it, and
  the guardian's email gets a sign-up link that joins that household.
- **Families who already use Somos Sports:** they're emailed the team's family code instead.
- **Birthdates:** required, because they decide what each player can do in the app.

Applying a schedule adds the events quietly, then tells the team once.
