# Production readiness review

_Reviewed 2026-11-27 by ten parallel agents. Five read each feature group end to end across the server, web, iOS and Android; five more checked every finding against the code. Findings are from reading code (a few confirmed with scratch tests), not from using the apps on devices._

**69 findings:** 3 blockers, 19 high, 36 medium, 11 low.

## Fix status (2026-11-28)

Every finding is now addressed. All 3 blockers, all 19 highs, all 36 mediums and all 11 lows are fixed, except two that are only partly fixed: native club screens on iOS and Android, and making custom forms on mobile. Both are marked below. Each fix has a server test (`npm test`: 124 pass), and the web, iOS and Android changes build.

The fixes come with four database migrations, which run on the next deploy:
- **23:** payment records survive household deletion, and payments get a `refunded` status. This one is already on dev.
- **24:** RSVP reminders.
- **25:** signed forms are kept when a form or player is deleted.
- **26:** a team setting for public clips.

What changed for people, in short:
- **Families:** a coach's family link works only for the confirmed account with the email it was sent to. A co-guardian invite works once, and the family is told who joined. Guardians can remove a co-guardian, leave a family and cancel invites. Teens no longer sign waivers or medical forms; a parent does.
- **Coaches and clubs:** staff can be removed (or leave), club owners can remove club roles, coach codes expire after 14 days, and each team has its own time zone (set from the creator's device, editable in team settings). A league game can't be moved or cancelled by one team; the league moves it with **Move game**, and both teams, subs and refs are told.
- **Money:** coaches, leagues and ticketing staff can refund card payments and ticket orders; refunds void tickets at the gate and take back the payee's share. Cancelling a ticketed event emails buyers and holds the payout. A line can't be paid twice, a trip can't be charged twice, typed amounts like "1,200" are read correctly in the apps, ticket emails show the venue's local time, and ticket checkout no longer trips Stripe's 30-minute minimum.
- **Safety:** a report never goes to the person reported; with nobody else to review it, Somos Sports staff (OPS_EMAILS) see it and are emailed. Notification settings now only silence routine pushes: safety reports, payments, requests and forms always arrive. Kids available to sub are shown only to coaches in their club or league, with a last initial.
- **Leagues:** a corrected bracket score moves the next-round game to the real winner. Each league lists its forms with how many have signed, and a second tap no longer makes a duplicate waiver.

Medium and low fixes, in short:
- **Families:** parents can correct a kid's name or birthday on every platform. An adult sibling with their own login manages only themself. "Download my data" covers everything stored about the family. Account and family-link emails are sent in the reader's language. A team code entered at sign-up joins the team in the apps.
- **Teams and schedule:**
  - Guests no longer see RSVPs or carpools.
  - Removing a player clears their future rides, RSVPs and shared details.
  - Managers can be invited with a manager code.
  - Jersey edits and roster removal work in the apps.
  - Directors and schedulers get "+ Event".
  - RSVP reminders are actually sent, a day ahead.
  - Leave alarms are cancelled when an event is cancelled or moved.
- **Chat:** a coach who leaves a team can't keep messaging its teens. Every platform loads older messages, and web catches up after a reconnect. Pushes and system messages are translated.
- **Money and ticketing:**
  - Families see only their own line on a charge.
  - Due dates appear in the team's time zone.
  - Signed waivers are archived, never deleted.
  - The apps confirm an order with Stripe before letting seats go.
  - One buyer can hold at most two unpaid checkouts per event.
  - Deleting a venue, section or seat with tickets gives a clear message.
- **Leagues:**
  - One team's final is a report. It becomes official when both teams agree, or when the league enters it, and the league's score updates both teams' records.
  - Scanners and ticketing staff no longer see free agents or place refs.
  - Leaving a division drops an unpaid fee, and acceptance respects the cap and the schedule.
  - Weekly rounds keep their local time across daylight saving.
  - The league can remove refs and staff on every platform, but never the last admin.
  - Public game clips are off until a coach turns them on; coaches are told when one goes public and can take it down.

Not yet verified on devices: the new app screens were built but not clicked through on iOS or Android.

## Before launch: setup and operations

- [ ] GitHub repository and remote (being set up), plus CI that runs `npm test`, type checks and both app builds
- [ ] `RESEND_API_KEY` on Railway: sign-up confirmation, password resets, family links, form reminders and tickets all need email
- [ ] `OPS_EMAILS` (import staff queue); `ANTHROPIC_API_KEY` optional for AI imports
- [ ] Stripe live mode, webhooks, and a refund path (see the money findings below)
- [ ] Production APNs and FCM push keys
- [ ] Postgres backups, error tracking (e.g. Sentry) and uptime alerts
- [ ] App Store and Play Store: privacy labels, age rating, COPPA review of under-13 flows
- [ ] Run Android on real devices end to end (so far it has only been compiled)
- [ ] Known open bug: an iOS sheet that flashes closed on first tap (screen not yet identified)
- [ ] End-to-end tests: none yet for web (e.g. Playwright) or the apps

## Blockers (3)

### Linking an imported family into an existing household deletes all of that family's payment lines, paid ones included — ✅ Fixed
*Accounts, families and privacy · Family linking after roster import · server, web, ios, android*

- **What happens:** 1) A coach imports a roster. 2) The coach creates 'Spring dues' for the team, or a parent pays by card through some route, or the coach marks a line paid in cash. 3) A parent who already has an account with kids gets the family link and taps Link, whether or not they match kids. 4) The imported household is deleted, and every payment line on it cascades away. Unpaid dues vanish from the coach's ledger and from the parent's Payments page. A paid card payment drops out of payout transfers, so the coach is never paid out. The same thing happens from the linkOnVerify path whenever the verifying parent has no kids... (that path joins the household instead, so it is safe). It also happens from acceptInvite with a family-link code (teams.ts:329).
- **Where:** web/src/lib/server/links.ts:333-349 (acceptLink): when the parent already has kids, the imported kids are merged (mergePlayer, links.ts:274) or moved into the parent's household, then `DELETE FROM households WHERE id = hid AND no users AND no players` runs at line 349. payments.household_id is `REFERENCES households(id) ON DELETE CASCADE` (schema.ts:606). mergePlayer moves roster, rsvps, attendance and form_responses but never payments. Team dues are written per household (payments.ts:280/286, createTeamCharge), and payouts are built from payments rows (payouts.ts:140, 209). I confirmed this with a scratch test against the in-memory DB. Before acceptLink, the imported kid's household had 1 dues line. Afterwards there were 0 payment rows for that player.
- **Fix:** Before deleting the imported household, re-point its rows to the destination household: `UPDATE payments SET household_id = ?` (plus player_id for merged kids), and do the same for stream_markers and any other household-scoped tables. Better still, change payments.household_id to ON DELETE RESTRICT or SET NULL so money rows can never be removed by a cascade.
- **Checked:** links.ts:333-349: when the parent already has kids, the imported kids are merged or moved into the parent's household, and then the imported household is deleted at line 349. payments.household_id is ON DELETE CASCADE (schema.ts:606). mergePlayer (links.ts:274-286) moves roster, rsvps, attendance and form_responses but not payments. createTeamCharge writes one line per roster household (payments.ts:280/282), so dues created after an import sit on the imported household and are lost on link. One correction: card earnings are recorded separately in payout_transfers at payment time (payouts.ts:137, and source_id is not an FK), so an already-paid card payment would still be paid out. Card payments are also unlikely before a guardian has linked. The real loss is due and cash/waived lines plus their history, after the common flow of import, then dues, then a multi-team parent linking.

### Every team's time zone is stuck at America/Los_Angeles, so imported schedules for non-Pacific teams land hours off — ✅ Fixed
*Teams, schedule and travel · Teams / time zones / schedule import · server, web, ios, android*

- **What happens:** A coach in New York creates a team and imports a spreadsheet saying 'Sat 9:00 AM vs Eagles'. The row is converted as 9:00 AM Pacific and stored as 12:00 PM Eastern. Every family's schedule, calendar feed and phone calendar shows noon, and families arrive 3 hours late. Feed descriptions for live-entered events say 'Starts 6:00 AM' when the event is at 9:00, and pushes say 'Now Sat 6:00 AM PST'.
- **Where:** web/src/lib/server/teams.ts:189 sets timezone to input.timezone ?? 'America/Los_Angeles'. None of the create-team clients send a timezone: web/src/routes/me/+page.svelte:37 (form fields), ios/SomosSports/Features/Teams/TeamsView.swift:169-172 and android/.../ui/screens/Teams.kt:127. updateTeam (teams.ts:218-237) has no timezone field, so it can never be fixed, and no client shows it. The stored zone still drives real conversions: imports.ts:569-575 applySchedule calls zonedToUtc(e.date, e.start, team.timezone) for every imported row; calendar.ts:202-207 writes 'Starts h:mm' in the ICS DESCRIPTION in the team zone; events.ts:597-605 and refs.ts:116 hard-code Pacific for every push or email time.
- **Fix:** Send the device or browser zone (Intl.DateTimeFormat().resolvedOptions().timeZone / TimeZone.current / ZoneId.systemDefault()) when creating a team. Make timezone editable in PATCH /teams/:id and in each client's team settings. Use the team zone in whenIn() and the ref notification text.
- **Checked:** teams.ts:189 defaults to 'America/Los_Angeles'. No web, iOS or Android client sends timezone: the only timezone matches are the Team model fields (Models.swift:133, Models.kt:90). updateTeam (teams.ts:218-237) has no timezone field. imports.ts:270-273 (teamZone, used to read the file) and 569-575 (applySchedule) convert the wall-clock times in the sheet with team.timezone. So every imported row for a non-Pacific team is shifted, and nothing in the UI warns the user. calendar.ts:202-206 writes the 'Starts' text in the ICS description in the team zone. events.ts:597-605 whenIn hard-codes Pacific (it does print the zone name, e.g. PST, which softens the push-text part). Events entered live are correct because clients send ISO times from the viewer's zone; imports are where the damage happens.

### The person being reported can see the report, who filed it, and close it themselves — ✅ Fixed
*Chat, notifications and Needs you · Message reports / moderation · server, web, ios, android*

- **What happens:** 1) A team has one coach (common). 2) The coach posts something inappropriate in Team chat, where teens 13+ are members. 3) A teen or parent reports it. 4) Nobody else is notified, because the coach is filtered out and there is no other staff. 5) The coach sees 'reported by <teen name>' in Needs you and in Reported messages, taps Mark handled, and the report is gone for good. Safeguarding reports reach only the person they are about, and the reporter's identity is exposed to them, which invites retaliation.
- **Where:** web/src/lib/server/chat.ts:707 removes the sender only from the push/feed audience (`.filter((u) => u !== m.sender_id)`). listReports at chat.ts:726 checks `moderatorsFor(...).includes(user.id)` and never excludes the reported sender. It returns reporterName (chat.ts:734). resolveReport at chat.ts:742-744 lets anyone listReports returns mark the report resolved. moderatorsFor for a team channel is just team_staff (chat.ts:691), and org admins are never added as a fallback. Needs you then shows the report to the sender (roles.ts:196-198). I confirmed this with a scratch test on the in-memory seed: the sole coach of 'Belmont Little League Majors' posted in Team chat and a parent reported it. listReports(coach) returned the report with the parent's name, and resolveReport(coach) closed it.
- **Fix:** Remove the reported sender from moderatorsFor everywhere (listReports, resolveReport, Needs you). Escalate when no independent moderator is left: club owners/directors, the org's admins, or TeamLedger staff. Consider hiding reporterName from moderators who are also in the reported conversation.
- **Checked:** chat.ts:707 drops m.sender_id only from the notify audience. listReports (chat.ts:716-739) keeps every open report whose moderatorsFor(...) includes user.id, does not exclude the reported sender, and returns reporter_name. resolveReport (743-745) lets anyone who can see the report resolve it. moderatorsFor for a team channel is just team_staff (691), with no org or club admin fallback. roles.ts adds a 'report' Needs-you item from listReports(user). So a sole coach who is reported sees the report and the reporter's name and can close it. Nothing else reads message_reports (schema.ts is the only other hit).

## High (19)

### Anyone holding a family link code can claim a family's kids; the code isn't tied to the invited email and isn't rotated when the coach fixes a wrong address — ✅ Fixed
*Accounts, families and privacy · Family links (/link/[code]) · server, web, ios, android*

- **What happens:** A coach types the wrong address for a family. A stranger gets an email saying '<Coach> added Ivy & Ike to Bayside Thunder' with the link. The coach notices and corrects the email, which resends with the same code. The stranger signs up from the original link, or signs in and taps Link, and becomes a guardian of the children. They can see the schedule, chat, the kids' birthdates and private profile, and RSVP. The real parent then gets 'Someone already linked this family'. The same happens if the coach pastes the link into a group chat.
- **Where:** web/src/lib/server/links.ts:310-360 (acceptLink) never compares user.email with r.guardian_email and doesn't require a verified email. Only declineLink (line 365) checks the address. The code is also a non-expiring household invite (createFamilyLink inserts invites with expires_at NULL, links.ts:68), so signup with the code drops a brand-new, unverified account straight into the kids' household (accounts.ts:50, 67). updateLink (links.ts:143-156) changes the email and resets status but keeps the same code, so the copy sent to the wrong address still works. previewLink (links.ts:266) shows full last names and birthdates to any signed-in user with the code. The coach UI also encourages copying the link into other channels.
- **Fix:** Bind acceptance to the invited address: require a verified user.email equal to guardian_email, or else send the request to the coach for approval. Rotate the code (and delete the old invite row) when updateLink changes the email. Give family-link invites an expiry. Don't return last names or birthdates in the preview until the acceptor is confirmed.
- **Checked:** acceptLink (links.ts:310-360) never compares user.email to guardian_email. Only declineLink checks it (line 365). createFamilyLink inserts a non-expiring household invite with the same code (links.ts:68-70), and signup with it joins the kids' household (accounts.ts:50-67). updateLink (links.ts:143-156) changes the email but never rotates the code, and nothing invalidates the old invite. The email text at links.ts:180 means the bearer-link design is deliberate ('sign in with another email from the same link'). Still, a mis-addressed link keeps working after the coach corrects the address. previewLink shows last names and birthdates to any signed-in holder (links.ts:266).

### Co-guardian invite codes can be used by any number of people for 14 days, without email verification or notifying the family, and there is no way to remove a guardian or revoke an invite — ✅ Fixed
*Accounts, families and privacy · Households and co-guardians · server, web, ios, android*

- **What happens:** A parent shares 'Join our household: …/signup?invite=ABC-123' in a family group text, or it gets forwarded. For two weeks anyone with it can create an account and silently become a full guardian of the children. They see the kids' private profiles, can read a teen's messages via activity, can remove kids or create logins, and receive all notifications. The real parents have no way to remove them. The same dead end applies to separated co-parents.
- **Where:** households.ts:305-318 (createHouseholdInvite) creates a 14-day code that is never consumed: neither teams.ts:328-345 (acceptInvite household branch) nor accounts.ts:48-52 (signup with a household invite) deletes it or records who used it. Neither path notifies the existing guardians. There is no API route to remove a guardian, leave a household or revoke an invite (routes/api/v1/household has only GET, invites POST and players). A grep for leave/remove guardian finds nothing on any platform. I confirmed with a scratch test that two different new sign-ups using the same code both joined the household with emailVerified=false.
- **Fix:** Make household invites single-use (delete the row on accept or signup, as markLinked already does). Optionally bind an invite to an email. Notify existing guardians when someone joins. Add 'remove guardian', 'leave household' and 'cancel invite' to the server and to all three clients.
- **Checked:** createHouseholdInvite (households.ts:305-318) makes a 14-day code, and findInvite only checks expiry (teams.ts:280-283). The acceptInvite household branch (teams.ts:328-345) and signup (accounts.ts:50-52) never delete the code or notify anyone. The only DELETE FROM invites statements are for family links and team invites. The household API has no guardian-removal or revoke route (routes/api/v1/household holds only invites and players). A grep for remove-guardian, leave-household or revoke finds nothing on web, iOS or Android. One mitigation: the inviter must have a verified email.

### Charging a trip twice creates a second charge for every family (no idempotency) — ✅ Fixed
*Teams, schedule and travel · Travel / trip costs · server, web, ios, android*

- **What happens:** Two staff members have the trip open, or one coach double-taps or retries on a slow connection. Both POST /trips/:id/charge go through and every family is billed the trip cost twice. Only the second charge is linked from the trip, so the first is easy to miss.
- **Where:** web/src/lib/server/trips.ts:344-357 chargeTrip never checks t.charge_id. Each call runs createTeamCharge (payments.ts:251-298), which inserts a new charge, a payment line per traveler or family, and a notification. It then overwrites trips.charge_id. Clients hide the button only once a refreshed trip has chargeId: TripCard.svelte:101, TravelViews.swift:495-503 (sets asking=false before the request finishes), Travel.kt:450-457.
- **Fix:** In chargeTrip, lock the trip row (SELECT … FOR UPDATE inside tx) and refuse with 409 if charge_id is already set. Disable the submit button while the request is in flight on all clients.
- **Checked:** trips.ts:344-357 chargeTrip never checks t.charge_id before calling createTeamCharge (payments.ts:251-298), which always inserts a new charge, its payment lines and the notifications. There is no idempotency layer for API requests (the only idempotency keys are on Stripe calls in payouts.ts). iOS TravelViews.swift:502-503 and Android Travel.kt:456-457 set asking=false right away, so 'Request trip costs' shows again while the POST is still in flight and can be tapped a second time. On web (TripCard.svelte) the form stays open with no busy guard, so a double submit also gets through. Two staff members can each charge the same trip.

### Mobile parses '1,200' as $1.20, and Android rounds cents down — ✅ Fixed
*Teams, schedule and travel · Travel / trip costs · ios, android*

- **What happens:** A US coach types '1,200' for a $1,200 hotel share. It becomes '1.200', i.e. 120 cents, and the server accepts it because the minimum is 50 cents. Every family is asked for $1.20. On Android, '19.99' becomes 1998 cents ($19.98). There is no confirmation step on either platform.
- **Where:** ios/SomosSports/Features/Teams/TravelViews.swift:502: Double(amount.replacingOccurrences(of: ",", with: ".")) * 100, rounded. android/.../ui/screens/Travel.kt:456: (amount.replace(',', '.').toDoubleOrNull() ?: 0.0) * 100 then .toLong() (truncates). The same truncation is in Money.kt:286 and Extras.kt:631. Web (TripCard.svelte:25) uses Math.round(Number(...)) and rejects '1,200'.
- **Fix:** Use a locale-aware currency parser (NumberFormat / Decimal(string:locale:)), or strip grouping separators, and use Math.round / .rounded() on Android. Show a confirm step with the parsed total and the number of families before posting.
- **Checked:** TravelViews.swift:502 turns the comma into a decimal point, so '1,200' becomes Double('1.200') = 1.2, i.e. 120 cents. createTeamCharge accepts any amount of at least 50 cents. Android Travel.kt:456 does the same replace and then .toLong(), which truncates: 19.99*100 = 1998.999..., stored as 1998. A grep found the truncating `* 100).toLong()` pattern only in Travel.kt; the cited Money.kt:286 and Extras.kt:631 lines did not match, so only the trip-cost path is confirmed. Web multiplies with Math.round and gets NaN for '1,200', which the server rejects. Neither mobile app has a confirmation step.

### A coach can edit, cancel or delete their own copy of a league match, and the other team's copy stays as it was — ✅ Fixed
*Teams, schedule and travel · Schedule / league games · server, web, ios, android*

- **What happens:** One coach moves a league game from 10:00 to 11:00, or cancels it for weather, on their own team. Their families see 11:00 or 'cancelled'. The opponent, the league schedule and refs assigned by match_id still see 10:00, so one team doesn't show up. Deleting the event also silently drops refs placed on it and any recorded video or score.
- **Where:** events.ts:506-549 updateEvent, 551-572 cancelEvent and 590-594 deleteEvent only check requireScheduleManager on the one event row. They never look at match_id. The org path updates every copy at once (orgs.ts:531: UPDATE events … WHERE match_id = ?). Deleting cascades the copy's ref_assignments, streams, game_scores and stat_entries (schema.ts:423, 469, 624, 634) and notifies no one (events.ts:590-594). Clients show Edit/Cancel/Delete whenever canManage is true (EventDetailView.swift:146/172, Event.kt:105/126, events/[id]/+page.svelte:115).
- **Fix:** For events with match_id, block edits to time, place and status (or route them to the org with a change request) and allow only notes and arrival time. Never hard-delete a match event or one with streams, scores or refs; cancel it instead and notify the people assigned.
- **Checked:** events.ts updateEvent (506-549), cancelEvent (551-572) and deleteEvent (590-594) only check requireScheduleManager on that one row and update or delete WHERE id = ?. They never look at match_id, while the org path uses WHERE match_id = ? (orgs.ts:531). No client code checks matchId before showing Edit, Cancel or Delete (a grep for matchId in event screens finds only ref-request code). Deleting the event notifies no one. The opposing team's copy and the league match keep the old time.

### Staff and club roles can't be taken away, and the staff invite code never expires and makes anyone a coach — ✅ Fixed
*Teams, schedule and travel · Staff roles / invites / clubs · server, web, ios, android*

- **What happens:** An assistant coach leaves, or the staff link gets forwarded to a parents' group chat. Whoever joins becomes a coach and sees minors' full names, ages and guardians (teams.ts:128-133), roster PDFs with birthdates, and can edit the schedule. The head coach can rotate the code but has no button to remove the person. A fired club director keeps owner/director access to every club team permanently.
- **Where:** Club roles: only addClubRole exists (teams.ts:420-428; clubs/[id]/roles/+server.ts has POST only). Nothing runs DELETE FROM club_roles anywhere in the server. Team staff: removeStaff exists (teams.ts:262-267, DELETE /teams/:id/staff/:userId), but no client calls it: the web team page lists staff read-only (teams/[id]/+page.svelte:221), as does Android (Teams.kt staff ListItem), and iOS has no call. Staff invite codes are created without expires_at (teams.ts:152-163, 201). acceptInvite inserts role inv.role ?? 'coach' (teams.ts:306). The code is shown to every staff member and shared as a /join link (+page.svelte:177-181; Android Teams.kt shows 'Coach code').
- **Fix:** Add DELETE /clubs/:id/roles (owner only, keep at least one owner) and remove-staff and leave-team buttons on web, iOS and Android. Give staff invites an expiry or single use, and let the inviter pick coach or manager.
- **Checked:** No DELETE FROM club_roles exists anywhere in the server. The clubs/[id]/roles route has only addClubRole (teams.ts:426). removeStaff (teams.ts:262-267) exists, but no web, iOS or Android code calls /teams/:id/staff/:userId; the web staff list (+page.svelte:221) is read-only. Staff invites are created without expires_at (teams.ts:152-163, 201, 243), and acceptInvite (teams.ts:306) makes the person a coach. The code is shown to anyone with canManageRoster. As staff, that person gets full last names and ages (teams.ts:128-130). Rotating the code is the only mitigation, and it does not remove anyone who already joined.

### Reports in adult-only private conversations go to no one, yet the reporter sees 'Thanks. It's been reported.' — ✅ Fixed
*Chat, notifications and Needs you · Message reports / moderation · server, web, ios, android*

- **What happens:** A coach sends a harassing private message to a parent. The parent taps Report and enters a reason. The app confirms it was reported, but no team staff, club, league or staff member is notified or can ever see it.
- **Where:** chat.ts:690-697: for a direct channel (no team_id/org_id), moderatorsFor returns only the guardians of players with their own login in the conversation. If every member is an adult, it returns []. reportMessage (chat.ts:700-713) still inserts the row and returns success. notify([]) is a no-op (notify.ts:66). No ops or staff view reads message_reports (grep finds only chat.ts/roles.ts/schema.ts). Web shows 'Thanks. It's been reported.' (web/src/routes/chat/[id]/+page.svelte:125). My scratch test checked every seeded user: none could see a report in a coach-to-parent DM ('people who can review adult DM report: 0').
- **Fix:** Route direct-conversation reports to the shared teams' other staff, the club or org admins, and/or a TeamLedger staff queue under /ops. Never report success when the moderator list is empty.
- **Checked:** moderatorsFor for a direct channel (chat.ts:693-697) returns only guardians of members who have player logins, so an all-adult DM gets []. reportMessage still inserts the row and returns success, and notify([]) returns early. No other code reads message_reports. Web shows 'Thanks. It's been reported.' at chat/[id]/+page.svelte:125. Also, in a DM with a minor, a guardian who is the sender is filtered out, but the other guardians remain.

### Turning off 'Schedule changes' silently drops safety reports, payments, join requests, form reminders and more, including from the in-app list — ✅ Fixed
*Chat, notifications and Needs you · Notification preferences · server, web, ios, android*

- **What happens:** A coach turns off 'Schedule changes' because the reschedule pushes are noisy. Later a parent reports a message in their team chat. The coach gets no push and nothing appears in Notifications. A parent who turned the toggle off also never sees 'Please sign: Medical form' reminders or payment notices.
- **Where:** notify.ts:64 maps every kind except chat and rsvp_reminder to the notify_changes column. Then notify.ts:71 keeps only `wanting` recipients for both the stored notification row (notify.ts:81-95) and the push. The toggle is labelled 'Schedule changes' on iOS (Features/Settings/SettingsView.swift:15) and Android (ui/screens/Settings.kt:88), and 'Schedule changes and new events' on web (routes/settings/+page.svelte:139). Affected kinds include safety (chat.ts:708), payment, join_request, ref_request, form_reminder (forms.ts:259), family_link, sub_offer and league.
- **Fix:** Map kinds to the preference they actually belong to (form_reminder to reminders, and so on). Always store the in-app row and apply preferences only to push. Treat safety (and probably payment) like event_cancelled/weather, so they always go out.
- **Checked:** notify.ts: prefColumn is notify_changes for every kind except chat and rsvp_reminder. recipients = wanting, except event_cancelled and weather. The stored notification insert and the push both loop over recipients, so the in-app feed is also suppressed. Kinds that go through this include safety (chat.ts:708), form_reminder (forms.ts:259), payment, join_request and others. Labels are 'Schedule changes and new events' on web (settings/+page.svelte:139) and 'Schedule changes' on Android (Settings.kt:88). The Android package is now com/siliwafer/somossports, not the path cited.

### A Stripe refund never voids the tickets or the dues line, and orgs and coaches have no way to refund at all — ✅ Fixed
*Payments, forms and ticketing · Refunds (tickets and dues) · server, web, ios, android*

- **What happens:** A buyer asks the org for a refund. The org cannot do it, so Somos staff refund in the Stripe dashboard. The order still shows Paid, the email, PDF and wallet QR still work, and the gate scanner shows 'Welcome in!'. The same goes for dues: a refunded family still shows as Paid, and the coach's Collected total still counts it.
- **Where:** payments.ts:467 sends charge.refunded only to payouts.chargeRefunded (payouts.ts:498-514), which reverses the payee's transfer and does nothing else. Nothing in the codebase ever sets ticket_orders.status='refunded' or ticket_items.status='refunded' for a refund. The only 'refunded' write is the late-payment seat conflict at tickets.ts:683. checkin.ts:125-127 only voids an item whose status is not 'sold', so a refunded ticket still scans as 'admitted'. The payment line stays 'paid'. Both UIs tell staff to refund in Stripe: ticket-events/[id]/+page.svelte:127 ('Buyers keep their tickets until you refund them in Stripe') and payments.ts:369 ('Refund them in Stripe first'). But all card money lands in the Somos Sports platform account (payments.ts:20, payouts.ts:4-6) and payees only have Express accounts, so they cannot refund platform charges. There is no refund API or button anywhere (grep 'refund' over src).
- **Fix:** Add a server-side refund action (whole order, single ticket, or payment line) for org admins, ticketing staff and team payees, done through the platform account. Have charge.refunded mark the order, items or line refunded (items to 'refunded', which also voids them at the gate).
- **Checked:** payments.ts:467 sends charge.refunded only to payouts.chargeRefunded (payouts.ts:498-514), which only adjusts payout_transfers. A grep for 'refund' in lib/server finds just one write that sets ticket_items 'refunded', at tickets.ts:683 (late-payment seat conflict), and nothing ever resets payments.status. checkin.ts:126 voids only status!=='sold', so a refunded ticket is still admitted. The UI copy at ticket-events/[id]/+page.svelte:127 and payments.ts:369 points staff to Stripe, and there is no refund API anywhere. Rated high, not blocker: the payee transfer is reversed correctly, so the money is right. What breaks is the ticket and dues state, plus the missing refund journey for orgs.

### Cancelling or rescheduling an event doesn't stop the payout or tell buyers; the money goes to the org at the original start time — ✅ Fixed
*Payments, forms and ticketing · Ticket event cancellation and payouts · server, web, ios, android*

- **What happens:** An org cancels a game the day before. Buyers get no email. At the original start time the hourly sweepPayouts sends the full ticket revenue to the org's Express account. Any later refund then depends on a transfer reversal, which fails once the org has been paid out to its bank, leaving Somos Sports to cover it. A postponed event also releases its money at the old date.
- **Where:** updateTicketEvent (tickets.ts:286-303) only writes the new status: no buyer notice or email and no change to payouts. recordTicketEarning sets hold_until = e.starts_at once, at payment time (payouts.ts:161). sendTransfer (payouts.ts:231-232) checks only hold_until, not the event's status. A starts_at change (tickets.ts:282) never updates hold_until. The payouts.ts:15-16 comment says the hold exists 'so a cancelled event can be refunded in full', but cancelling doesn't extend it.
- **Fix:** On 'cancelled', hold every ticket_order transfer for the event (status held, hold_until null or far future) and email or notify buyers. On a starts_at change, update hold_until. In sendTransfer, refuse ticket transfers whose event is cancelled.
- **Checked:** updateTicketEvent (tickets.ts:286-303) writes only starts_at and status. recordTicketEarning sets holdUntil = starts_at once (payouts.ts:161). sendTransfer (payouts.ts:232) and the sweep query (payouts.ts:293) check only hold_until, never the event's status, and nothing ever updates hold_until. Cancelling sends buyers no notice. A cancelled event therefore pays out at its original start time, which contradicts the hold's stated purpose in payouts.ts:15-16.

### Families can be charged twice for one line; a second card payment is taken and silently dropped — ✅ Fixed
*Payments, forms and ticketing · Dues and fees checkout (Stripe) · server, web, ios, android*

- **What happens:** Two guardians in one household both tap Pay, one on iOS and one on web, or one parent opens Checkout twice. Both complete and Stripe charges the card twice. The line shows paid once. The second charge belongs to nobody: no payout to the team and no refund. Likewise, if a coach marks 'cash' while the family has a Checkout tab open and the family then pays, the card money is kept by the platform and the team never gets it.
- **Where:** startCheckout (payments.ts:398-411) creates a new Checkout Session on every tap: no idempotency key, no expires_at (Stripe's default is 24h), and earlier open sessions are never expired. checkout_id is just overwritten. markPaid (payments.ts:414-423) updates WHERE status = 'due' and returns quietly if nothing changed, so a second completed session (or a card payment after a coach marked the line cash via markLine, payments.ts:357) records nothing. No earning, refund or alert follows.
- **Fix:** Reuse or expire the previous open session before creating a new one, and pass an idempotency key. In the webhook and confirm path, when markPaid changes no row for a card payment, refund it automatically (or flag it for staff). markLine should refuse to change a line while a checkout is open.
- **Checked:** startCheckout (payments.ts:389-411) creates a new session on every call, with no idempotency key and no expiry of the earlier session, and overwrites checkout_id. markPaid (payments.ts:414-423) uses WHERE status='due' and returns silently when 0 rows change. A second paid session, or a card payment after markLine set the line to cash, records nothing: no earning and no alert.

### Ticket Checkout's expires_at is set just under Stripe's 30-minute minimum, so paid ticket sales likely fail in production — ✅ Fixed
*Payments, forms and ticketing · Ticket checkout (Stripe) · server, web, ios, android*

- **What happens:** On a server with STRIPE_SECRET_KEY, any buyer of a priced ticket gets an error at 'Continue to payment', because the session's expiry is a few hundred milliseconds under 30 minutes from creation. Free and test-mode orders work, so this doesn't show up in development.
- **Where:** tickets.ts:525 computes holdUntil = Date.now() + 30 min before releaseExpired, the whole seat-hold transaction and the Stripe call. tickets.ts:646 then sends expires_at = floor(holdUntil/1000). The comment at tickets.ts:35 notes 30 minutes is Stripe's shortest lifetime, and Stripe measures that minimum from session creation, which happens later. When Stripe rejects it, placeOrder releases the order and throws (tickets.ts:661-664). Tests never exercise the real Stripe path (tickets.test.ts uses the test provider).
- **Fix:** Set expires_at to 31-35 minutes from the moment of the Stripe call, and make the seat hold at least that long, or extend hold_until after the session is created.
- **Checked:** holdUntil is computed at tickets.ts:525, before releaseExpired, the seat transaction and the Stripe POST. tickets.ts:646 sends floor(holdUntil/1000) as expires_at, so by session creation it is strictly under 30 minutes away. Stripe requires expires_at to be at least 30 minutes after session creation. On error, the catch at tickets.ts:661-664 releases the order and rethrows. Only the test provider is exercised in tests. Whether Stripe rejects this depends on its strictness, which I can't check from the code, but its documented contract says it will.

### Ticket emails and PDFs show the event time in the server's UTC, not the venue's time — ✅ Fixed
*Payments, forms and ticketing · Ticket emails and PDF · server*

- **What happens:** A game at 7:00 PM Pacific: the buyer's email and the attached PDF say '2:00 AM' on the following day. Buyers turn up at the wrong time, or think the ticket is for the wrong day.
- **Where:** ticketmail.ts:160 (PDF) and ticketmail.ts:226 (email body) call toLocaleString(..., { hour, minute, ... }) with no timeZone. Nothing sets TZ (start.mjs and railway.json have none). events.ts:596-605 hardcodes America/Los_Angeles precisely because 'server text has no viewer timezone', but ticketmail doesn't.
- **Fix:** Format with an explicit timeZone: a venue or org timezone column, or at least the same zone events.ts uses, and include timeZoneName.
- **Checked:** ticketmail.ts:160 (PDF) and :226 (email) call toLocaleString with hour and minute but no timeZone. start.mjs, railway.json and src set no TZ. events.ts:604 shows the codebase knows to pin America/Los_Angeles for server text. On a UTC host, evening Pacific events show the next day's early-morning time.

### Teens (13-17) can sign liability waivers and medical forms for themselves, and guardians are then never asked — ✅ Fixed
*Payments, forms and ticketing · Forms (waivers, medical) · server, web, ios, android*

- **What happens:** A 15-year-old opens Today, sees the team waiver and medical form, types their name and submits. The coach sees 'Signed' and the parent is never reminded. The org holds a waiver signed by a minor, and medical info no guardian confirmed.
- **Where:** submitForm checks canRsvpFor (forms.ts:209), which allows a player's own login whenever the tier isn't 'child' (policy.ts:176), so teens pass. formTodos lists forms to any user with a playerId (forms.ts:173,183). The module doc (forms.ts:4-5) says only 'an adult player for themselves'. remindForm skips signed players (forms.ts:244-249), so once a teen has signed, guardians get no reminder.
- **Fix:** Allow form submission only from guardians (isGuardian) or adult players. Hide forms from teen todos, or show them read-only with 'Ask a parent to sign'.
- **Checked:** submitForm gates only on canRsvpFor (forms.ts:209), which returns true for a player's own login whenever the tier isn't 'child' (policy.ts:176-177), so 13-17-year-olds pass. formTodos admits user.playerId (forms.ts:173). The module doc (forms.ts:4) and remindForm (which adds self only when the tier is 'adult') show the intent was adults only. remindForm skips signed players, so guardians are never asked.

### Org admins can create league waivers but no screen lists them: no signature tracking, reminders or delete, and every tap makes a duplicate — ✅ Fixed
*Payments, forms and ticketing · League forms · web, ios, android*

- **What happens:** An org admin taps '+ League waiver' and nothing visible happens, so they tap again. Every family in the league gets two notifications and two waivers to sign. The admin can't see who has signed, can't send reminders and can't delete the duplicate.
- **Where:** Creation is a one-tap POST on web (orgs/[id]/+page.svelte:165), iOS (OrgViews.swift:156) and Android (Extras.kt:440). GET /leagues/:id/forms (leagueForms, forms.ts:167) is never called by any client (grep). League forms do appear on team pages, but canManageForm needs org admin (forms.ts:50-53), so coaches can't see status or remind. createForm notifies every family in the league each time (forms.ts:137-140).
- **Fix:** Add a league forms list to the org or league screen on all three platforms, linking to the existing form status, remind and delete views. Make creating a duplicate same-kind league form idempotent, or ask for confirmation.
- **Checked:** The only league-form calls in clients are the POST buttons at orgs/[id]/+page.svelte:165, OrgViews.swift:156 and Extras.kt:440. No client calls GET /leagues/:id/forms. canManageForm for a league form needs org admin (forms.ts:50-53), so team staff can't remind or delete. createForm notifies every family in every accepted team on each tap (forms.ts:137-140). Side note: leagueForms (forms.ts:167) also has no access check at all.

### Correcting a bracket score moves the winner forward but the next-round game stays on the loser's schedule — ✅ Fixed
*Leagues, refs, subbing and media · League bracket · server*

- **What happens:** Verified in the in-memory DB. A 4-team bracket has both semifinals scored, so the final is on the two winners' schedules. The admin corrects semifinal 1 to 1-5 so the away team won. The final's match row now has the real winner, but the events for the final still belong to the original (losing) team. The real winner's families never see the final on their calendar, and the eliminated team is told to show up.
- **Where:** web/src/lib/server/orgs.ts:507-511: recordScore on an already-final match is allowed if the next match isn't final yet. finish() (:485-495) writes the new winner into next_match.home/away_team_id. putOnSchedules (:459) then returns early because events for that match already exist (`if (await get('SELECT 1 FROM events WHERE match_id = ?', matchId)) return;`). The existing events keep the old team_id and opponent name.
- **Fix:** When a corrected result changes which team fills a next-round slot, delete or move the old team's event for that match and create one for the new team, notifying both. Or block corrections that change the winner once the next match is on schedules, unless that's handled.
- **Checked:** recordScore (orgs.ts:507-511) allows correcting a final match while the next match is unplayed. finish() (:485-495) writes the new winner into the next match. putOnSchedules (:459) returns early if any events exist for that match, and nothing updates events.team_id or opponent. So the real winner never gets the next-round game, and the eliminated team keeps it.

### Anyone can make a team and list kids who are available to sub, with full name, age and city — ✅ Fixed
*Leagues, refs, subbing and media · Subbing / sub availability · server, web, ios, android*

- **What happens:** A stranger signs up, creates a 'soccer' team, and calls GET /teams/<their team>/available-subs. They get the full names, ages and towns of every minor whose parent (or who, as a teen) turned on 'available to sub' for soccer. They can then ping those families.
- **Where:** web/src/lib/server/roles.ts:239-252 availableSubs() only checks canManageSchedule on the caller's own team. It returns every sub_availability row in that sport across the whole platform: full name (`p.first_name || ' ' || p.last_name`), age, city, positions and userId, up to 50. teams.ts:166-176 createTeam lets any adult account create a team instantly and become its coach. setSubAvailability (roles.ts:216-218) accepts a guardian's child or a teen's own player via canRsvpFor. inviteSub (:255-265) then lets that coach push-notify the family.
- **Fix:** Don't expose minors in this list to arbitrary coaches. At minimum, show first name plus age band only, limit it to teams in the same organization or club or nearby verified teams, and exclude under-18 players unless the guardian opts in to being listed to a specific team.
- **Checked:** roles.ts:239-252 availableSubs only checks canManageSchedule on the caller's own team. It returns up to 50 opted-in players platform-wide for that sport, with full name, age, city and userId, and has no distance filter despite the 'coaches near you' copy (Subbing.svelte). teams.ts:166-176 createTeam lets any adult, non-player account create a team. Availability is opt-in, but minors' identities are exposed to anyone willing to create a throwaway team.

### An accepted sub can't be removed; cancelling the request keeps their access; subs aren't told of cancellations or time changes — ✅ Fixed
*Leagues, refs, subbing and media · Subbing · server, web, ios, android*

- **What happens:** A coach accepts the wrong kid, or no longer needs a sub, and cancels the request. The sub's family keeps the game, with its street address, on their calendar and keeps guest access. There is no button anywhere to remove them. If the coach later cancels the game or moves it an hour, the sub's family gets no notification and shows up at the old time.
- **Where:** web/src/lib/server/subs.ts:203 decideOffer rejects anything not 'pending', so an accepted offer can't be undone by the team. cancelSubRequest (:127-133) only flips sub_requests.status. events.ts:348-358 subPlayersOn and events.ts:219-227 listEvents grant access and show the event for any accepted offer, with no check on r.status. events.ts:543/562/583 updateEvent, cancelEvent and restoreEvent notify teamAudience(team), which per notify.ts:36-45 is only staff, roster families and roster players. Accepted subs are never included.
- **Fix:** Add a team-side 'remove sub' action (accepted → declined or removed) and revoke access when the request is cancelled (check r.status in subPlayersOn and listEvents). Include accepted subs' households in the audience for event changes and cancellations.
- **Checked:** subs.ts:203 rejects deciding non-pending offers. The only other status change is withdrawOffer (:181-186), which only the sub's own family can do. cancelSubRequest (:127-133) leaves accepted offers alone, and listEvents (events.ts:219-227) plus subPlayersOn (:348-358) ignore sub_requests.status. teamAudience (notify.ts:36-45) leaves out subs, so their families miss notices about edits and cancellations.

### League games can't be rescheduled from any app; a coach's edit only changes their own copy; org edits notify nobody — ✅ Fixed
*Leagues, refs, subbing and media · League scheduling · server, web, ios, android*

- **What happens:** Rain moves Saturday's 9am league game to 11am. The org has no button to do it. If the home coach edits their event, their families see 11am while the away team, the ref and the public league page still say 9am. If the org uses the API, families' events change silently, with no push.
- **Where:** PATCH /api/v1/matches/[id] (routes/api/v1/matches/[id]/+server.ts → orgs.ts:519-534 updateMatch) exists, but no client calls it. A grep for a non-score '/matches/' call in web/src, ios/SomosSports and android finds nothing. updateMatch writes the events rows directly and calls no notify(), and assigned refs aren't told. events.ts:506-545 updateEvent has no match_id guard, so a team coach editing the league game edits only their team's event. The match row, the opponent's event and the ref's view (refs.ts:195 reads matches.starts_at) stay at the old time. There is also no endpoint to delete, unschedule or re-run a division's schedule (orgs.ts:379 rejects re-scheduling).
- **Fix:** Add a 'move game' UI for org staff on web, iOS and Android that calls PATCH /matches/:id, and notify both teams' audiences plus the assigned refs. Make team-side edits of a match-linked event either blocked (tell them to ask the league) or routed through updateMatch.
- **Checked:** The only /matches/ calls in web, iOS (ios/SomosSports) and Android (com/siliwafer/somossports) are POST /matches/:id/score. No client calls PATCH. updateMatch (orgs.ts:519-534) updates events but calls no notify(). updateEvent (events.ts:506+) has no match_id guard, so a coach's edit changes only their team's copy. refs.ts:195 reads matches.starts_at. scheduleDivision (:379) refuses to re-run.

## Medium (36)

### Deleting the last guardian's account cascade-deletes the household's payment history and dues — ✅ Fixed
*Accounts, families and privacy · Account deletion · server, web, ios, android*

- **What happens:** A parent pays $150 dues by card. Before the next payout run they delete their account in Settings, on any platform. The household is deleted, its payment rows cascade away, and the team never receives that money in a payout. Their unpaid dues lines also disappear from the coach's 'who owes' view. Refunding the charge later is impossible because the record is gone.
- **Where:** web/src/lib/server/accounts.ts:202-224 (deleteAccount): for the last guardian it runs `DELETE FROM households WHERE id = ?` (line 215). payments.household_id is ON DELETE CASCADE (schema.ts:606). There is no check for outstanding or recent paid lines and no refund handling. payouts.ts:209 selects only from the payments rows that remain.
- **Fix:** Keep financial rows when a household is deleted: make the FK SET NULL or RESTRICT, and snapshot the payer's name on the payment. Optionally block deletion, or warn, while card payments are still waiting for payout.
- **Checked:** accounts.ts:213-215 deletes the household for the last guardian, and payments cascade (schema.ts:606). Partly refuted: card earnings are stored in payout_transfers when the payment comes in (payouts.ts:137-148), and source_id has no FK, so the team still gets paid out. What is lost is the coach's ledger history, the record needed to refund, and the who-owes lines. That is real but less severe, and it only happens on a deliberate account deletion.

### Private details stay visible to a team's coaches after the player leaves that team — ✅ Fixed
*Accounts, families and privacy · Player private profiles · server, web, ios, android*

- **What happens:** A family shares a 15-year-old's phone, email, school, GPA and photo with Team A, then leaves or is removed from Team A. Team A's coaches, and club owners and directors, can still load GET /api/v1/players/<id>/profile indefinitely. The family sees no sign of this share. It is only cleared if they happen to save their profile again with sharedTeamIds.
- **Where:** profiles.ts:44-48 (sharedWithMe) grants access from any profile_shares row plus canManageRoster on that team, with no check that the player is still on the roster. Nothing deletes profile_shares when a roster row is removed (the only DELETE is in setShares, profiles.ts:159). The family's profile screen lists only current non-archived roster teams (profiles.ts:63-70), so the stale share is invisible and can't be unticked directly.
- **Fix:** In sharedWithMe, also require a current roster row for (player, team). Delete profile_shares when a player is removed from a roster, or from a team when it is archived or deleted.
- **Checked:** sharedWithMe (profiles.ts:44-48) checks only profile_shares plus canManageRoster, not roster membership. The only profile_shares DELETE is in setShares (profiles.ts:159). The family's team list joins on current, non-archived roster teams (profiles.ts:63-70), so a stale share is invisible to them. It is cleared only when they save shares again.

### A sibling who turns 18 silently becomes a full guardian over younger siblings — ✅ Fixed
*Accounts, families and privacy · Age tiers (child/teen/adult) · server, web, ios, android*

- **What happens:** A family has an 18-year-old and a 15-year-old, both with their own logins. On the older child's birthday they gain the guardian menu: they can open 'View recent activity' on the 15-year-old and read the sibling's team-chat messages, remove the sibling's login, or delete the sibling's player profile.
- **Where:** policy.ts:66-69: isGuardian returns true for any player login whose tier is adult. requireGuardianOf (households.ts:101-106) then lets that login removePlayer (deleting siblings and their team spots), create or remove siblings' logins, and read teenActivity (households.ts:322-355), which shows a sibling's chat messages. createHouseholdInvite (households.ts:305) lets them invite more 'guardians'. Parents get no notice and there is no way to undo this.
- **Fix:** Separate 'adult player' from 'guardian'. An 18+ player login should manage only themselves unless a guardian explicitly promotes them. At minimum, exclude teenActivity, removePlayer and login management of other players.
- **Checked:** isGuardian (policy.ts:66-69) is true for any player login whose tier is adult. requireGuardianOf (households.ts:101-106) checks only the household and isGuardian. That gates removePlayer, login management and teenActivity (which returns the sibling's sent messages, households.ts:322-355), plus createHouseholdInvite. This is documented as intended ('An adult (18+) player counts as one too'), but the sibling privacy impact is real.

### A kid's name or birthdate can't be corrected on any platform, even though the birthdate decides the COPPA tier — ✅ Fixed
*Accounts, families and privacy · Household players · web, ios, android*

- **What happens:** A parent enters 2012 instead of 2016, or a coach's import has a typo. The 10-year-old is treated as a teen, so they can get a login without the COPPA consent flow, plus chat and RSVPs. The only fix is to remove the player, which also removes their team spots and RSVPs, and re-add them.
- **Where:** The server supports PATCH firstName/lastName/birthdate (households.ts:150-169, routes/api/v1/household/players/[id]/+server.ts). But every client only sends color: web family/+page.svelte:42 (setColor only), ios FamilyView.swift:92 (update(["color": …]) is the only update call), android Family.kt:98. Imported kids come with coach-typed birthdates (imports.ts:537).
- **Fix:** Add name and birthday editing to the player screen on web, iOS and Android. The server already guards the 13+ to under-13 change when a login exists.
- **Checked:** The server PATCH supports firstName, lastName and birthdate (households.ts:150-160) and guards the case where a correction moves a kid under 13. Clients only ever send color: web family/+page.svelte:42 (setColor), iOS FamilyView.swift:92/207, Android Family.kt:98. No other web route edits names or birthdates.

### Android has no way to view a teen's activity or remove a player — ✅ Fixed
*Accounts, families and privacy · Family screen (Android) · android*

- **What happens:** An Android parent of a 14-year-old reads 'You can see their activity' but finds no button for it. They also can't remove a child added by mistake.
- **Where:** web family/+page.svelte:43 and :57, and ios FamilyView.swift:116 and :191, call /household/players/{id}/activity and DELETE /household/players/{id}. android Family.kt only calls PATCH color (98), login create and remove (104, 108, 176) and add (148). Android's own copy at Family.kt:163 promises 'You can see their activity'.
- **Fix:** Add 'View recent activity' for teen logins and 'Remove from household' (with a confirm dialog) to Android Family.kt, matching iOS.
- **Checked:** Android Family.kt has PATCH color (98), DELETE and POST login (104/108/176) and POST add (148). It has no /activity call and no DELETE /household/players/{id}, and no other Android file calls them. iOS FamilyView.swift:116 and :191 and web +page.svelte:43/57 have both. The Android copy at Family.kt:163 promises 'You can see their activity'.

### The 'Download my data' export leaves out much of what is stored about children and about player logins — ✅ Fixed
*Accounts, families and privacy · Data export · server, web, ios, android*

- **What happens:** A parent requests their child's data and gets a file without the child's medical form answers, school, GPA, photo or recruiting-link history. An 18-year-old player login exporting their own data gets account rows only.
- **Where:** accounts.ts:150-195 (exportData). Its comment says it covers COPPA, GDPR and state access requests, but it omits player_profiles (phone, email, school, GPA, photo, Instagram), form_responses (medical and waiver answers), payments and ticket orders, share_links and their view logs, free_agents, sub_availability and roster PDFs. For a player login (`guardian = !user.playerId`, line 156) it exports nothing about the player record at all: no teams, RSVPs or profile. iOS and Android just open the web settings page (SettingsView.swift:40, Settings.kt:126).
- **Fix:** Include the player-scoped tables for every player the user may act for (myPlayerIds, which also covers a player's own login), and add payments, form responses, profiles, share links and sub or free-agent rows.
- **Checked:** exportData (accounts.ts:150-195) has no player_profiles, form_responses, payments or ticket orders. For a player login, guardian is false (line 156), so players, teams and rsvps come back empty and only account-level rows are exported. The doc comment claims it covers COPPA and GDPR access requests.

### Club registrars can start imports but can never apply a roster, schedule or form — ✅ Fixed
*Accounts, families and privacy · Data imports (club scope) · server, web, ios, android*

- **What happens:** A club registrar opens 'Bring your data', uploads a roster spreadsheet, reviews it and taps Apply. They get 'Only coaches can add players to this team'. Ops staff applying the same file get the same error.
- **Where:** imports.ts:67 and :87 let the 'registrar' role list and run club imports. But applyRoster requires canManageRoster (imports.ts:511 → policy.ts canManageRoster: staff, owner or director), applySchedule requires canManageSchedule (owner, director or scheduler), and createForm requires canManageSchedule (forms.ts:110). Staff applying on their behalf also act as the creator (imports.ts:466), so their apply fails the same way.
- **Fix:** Either drop registrar from importScopes and canRunScope, or let registrars apply roster imports for club teams (and schedule or forms if intended). Make the permission checks consistent.
- **Checked:** canRunScope and the scope listing include 'registrar' (imports.ts:67, :89). applyRoster requires canManageRoster, which allows only team staff or club owner/director (policy.ts:149-153). Schedules and forms require canManageSchedule, which allows staff plus owner, director or scheduler (policy.ts:112-119, 139-141; forms.ts:110). Ops staff apply as the creator (imports.ts:466), so their apply fails the same way.

### Whoever created an import keeps access to its files (rosters with minors' birthdates and guardian contacts) after being removed from the team or club — ✅ Fixed
*Accounts, families and privacy · Data imports · server, web, ios, android*

- **What happens:** A coach imports a roster with kids' birthdates and parents' emails and phones, then is removed from the team. They can still open the import from Me, download the original spreadsheet, and read the ops conversation.
- **Where:** imports.ts:112-115 (requireImport) allows `r.created_by === user.id` with no check that they still run the scope. listImports (imports.ts:209) always includes imports the user created. toFile hands out 24h download URLs for the raw uploaded files (imports.ts:147).
- **Fix:** Require canRunScope (or ops) for every import access, and treat created_by only as the person to notify.
- **Checked:** requireImport (imports.ts:112-115) allows r.created_by === user.id with no check that the creator still runs the scope. canRunScope would correctly fail for a removed coach, but the created_by shortcut bypasses it.

### Account emails (verify, reset, COPPA consent notice, share links) are English-only, and family-link emails are written in the coach's language — ✅ Fixed
*Accounts, families and privacy · Language / locale · server*

- **What happens:** A Spanish-speaking parent with the app set to es gets the COPPA consent notice for their 10-year-old in English. A Spanish-speaking coach importing a roster sends Spanish invites to English-speaking families, and the reverse.
- **Where:** email.ts:75-130 and onward: verifyEmail, resetPassword, consentRequest, consentConfirmed and shareLinkEmail are hard-coded English strings with no locale. links.ts:170-179 (deliver) uses t(), which is the request's locale (the coach's), even when the recipient has an account with a chosen locale (localeOf in locale.ts exists but isn't used).
- **Fix:** Pass the recipient's locale (localeOf(userId), or the request locale at sign-up) into the email templates and translate them through the catalog. For family links, use the linked account's locale when there is one.
- **Checked:** The email.ts templates (verifyEmail, resetPassword, passwordChanged, consentRequest) are hard-coded English. deliver (links.ts:170-180) uses t(), which is the request's locale (locale.ts:14), that is, the coach's. localeOf exists (locale.ts:17) and is used only by notify.ts. Push notifications are localized per recipient; emails are not.

### Roster imports and co-guardian invites tell people to 'create your login', but sign-up is refused, even with an invite code — ✅ Fixed
*Accounts, families and privacy · Sign-up while sign-ups are closed · server, web, ios, android*

- **What happens:** With sign-ups closed in production, a coach imports a roster and families get 'Create your login… your kids will already be there'. The link leads to 'We're not taking new accounts yet'. Co-guardian invites dead-end the same way.
- **Where:** accounts.ts:38 throws forbidden whenever signupsOpen() is false, before looking at inviteCode. The code comment says TEAMLEDGER_SIGNUPS_CLOSED is 'still set on production'. links.ts:177-180 (deliver) still emails non-account parents 'Create your login…', and Android Family.kt:126 and web share '/signup?invite=…' for co-guardians.
- **Fix:** Allow sign-up when a valid household, family-link or team invite code is supplied, or suppress or alter the invite emails while sign-ups are closed.
- **Checked:** accounts.ts:38 throws forbidden before inviteCode is read, whenever SOMOSSPORTS_SIGNUPS_CLOSED or TEAMLEDGER_SIGNUPS_CLOSED is set. The comment says the latter is 'still set on production'. I cannot verify the live environment from code. When it is set, family-link emails ('Create your login', links.ts:180) and co-guardian signup links dead-end.

### Leave alarms keep firing after the event is cancelled or moved — ✅ Fixed
*Teams, schedule and travel · Leave alarms / drive times · ios, android*

- **What happens:** A parent taps 'When to leave' at 8am for a 5pm practice. At noon the coach cancels for weather, or moves it to 7pm. At 4:25pm the phone still says 'Leave in 5 minutes'.
- **Where:** Alarms are scheduled only from the Today 'When to leave' tap: TodayView.swift:383-395 → LeaveAlerts.schedule (LeaveAlerts.swift:48-62); Today.kt:88-97 → LeaveAlarm.schedule (LeaveAlarm.kt:24-34, AlarmManager PendingIntent keyed by eventId hash). Nothing removes them: there is no removePendingNotificationRequests or AlarmManager.cancel on event_cancelled or event_changed pushes, on sync, or on sign-out. On Android, schedule() returns early without cancelling an existing alarm when the new time is past or the drive is long.
- **Fix:** When a cancel or change push arrives, and on every Today/schedule refresh, cancel any leave alarm whose event is now cancelled or has a different leaveAt, then reschedule. Clear all leave alarms on sign-out.
- **Checked:** LeaveAlarm.kt:24-34 schedules an AlarmManager broadcast. There is no cancel() anywhere, and LeaveReceiver shows the notification without checking whether the event is still on. schedule() returns early for past or long-drive times without cancelling an existing alarm. The only scheduling call is Today.kt:95. On iOS, LeaveAlerts.swift:52 removes the pending request only when re-scheduling the same id. Nothing removes alarms when an event is cancelled or changed, on sync, or on sign-out.

### Refs and other guests see the team's RSVP list and carpool, and can offer rides to the kids — ✅ Fixed
*Teams, schedule and travel · Event detail / carpools · server*

- **What happens:** A league assigner requests an adult ref they've never met for a U10 game. Before even accepting, the ref can open the event and see which named children are riding with which parent, plus ride notes (often pickup spots). They can also offer a ride, and the team gets a push that a stranger is driving.
- **Where:** requireEvent (events.ts:340-345) lets in guestAccess users (events.ts:361-371): any ref with status 'requested', 'accepted' or 'assigned', and sub families. eventDetail then returns the whole roster's names and RSVP statuses (events.ts:387-411) and ridesFor with driver names, notes and each child passenger (events.ts:672-700, 416). offerRide (events.ts:702-731) only needs requireEvent and canDrive, so a ref can post a ride and the whole team is notified '{ref} is driving'.
- **Fix:** In eventDetail, return rsvps/rides only when teamAccess is set (staff or family). Give guests a reduced view, and require teamAccess in offerRide and joinRide.
- **Checked:** requireEvent (events.ts:339-344) lets in anyone guestAccess returns. guestAccess (361-371) includes refs whose status is merely 'requested'. eventDetail returns RSVPs for every rostered player: first name, last initial and status (387-411). It also returns ridesFor (672-700), with driver names, ride notes and each child passenger's first name. offerRide (702-731) only needs requireEvent and canDrive, then notifies the whole team audience '{name} is driving'. Severity stays medium because non-staff see only last initials.

### Club directors and schedulers have no '+ Event' on the Schedule tab anywhere, and no way at all to add an event on Android — ✅ Fixed
*Teams, schedule and travel · Schedule / event creation for club staff · web, ios, android*

- **What happens:** A club scheduler on Android, who is in no team's team_staff, can't add a practice. On web or iOS the Schedule tab shows no '+', so they have to know to open each team page.
- **Where:** The server allows it (policy.ts:139-142: access 'club' can manage the schedule). The Schedule screens gate the button on access === 'staff': web/src/routes/+page.svelte:21,92; ScheduleView.swift:39,79; Schedule.kt:101,134. Web and iOS have a second entry point on the team page (teams/[id]/+page.svelte:102, TeamsView.swift:314-316). Android's team screen has none (Teams.kt:184-280), and its only route to EventFormScreen is the Schedule '+' (Root.kt:165,176).
- **Fix:** Gate the Schedule '+' on teams.some(canManage) on all platforms, and add 'Add event' to the Android team screen when t.canManage.
- **Checked:** policy.ts:115-118 gives owner, director and scheduler 'club' access, and canManageSchedule allows club access (139-142). The Schedule '+' is gated on access === 'staff' on all three platforms: web +page.svelte:21/92, ScheduleView.swift:39, Schedule.kt:101/134. Web teams/[id]/+page.svelte:102 and iOS TeamsView.swift:314 show Add event when canManage is true (canManageSchedule, teams.ts:77). On Android the only navigate('event-new') is from ScheduleScreen (Root.kt:165), so a club-only user has no way to add an event there. EventFormScreen itself would accept canManage teams.

### Editing jersey numbers and removing a player (including a parent taking their own kid off a team) exist only on web — ✅ Fixed
*Teams, schedule and travel · Roster tools · ios, android*

- **What happens:** A coach at the field on a phone can't set jersey numbers before a game or remove a player who quit. A parent whose child left the team can't leave it from the app and keeps getting schedule and chat notifications.
- **Where:** PATCH and DELETE /teams/:id/roster/:playerId (teams.ts:247-260) are called only from web/src/routes/teams/[id]/+page.svelte:76,85. Nothing in ios/SomosSports or android/... calls /roster/. Android shows the roster read-only (Teams.kt:268-275).
- **Fix:** Add jersey/position edit and 'Remove from team' for canManageRoster, and 'Leave team' for the player's guardian, on iOS and Android.
- **Checked:** /teams/:id/roster/:playerId is called only from web teams/[id]/+page.svelte:76 (PATCH jersey) and :85 (DELETE). Grepping ios/SomosSports and the Android sources finds no /roster/ calls. iOS and Android only display jersey numbers (e.g. TeamsView.swift:453).

### Club creation, club overview and club role management are missing on iOS and Android — ✅ Partly fixed: club rows in the apps open the club's web page ("Manage on the web"); native club screens are still to do
*Teams, schedule and travel · Clubs · ios, android*

- **What happens:** A club owner on a phone can't create the club, see the club dashboard (teams, totals, staff) or add a director or scheduler. They have to use the website.
- **Where:** The /clubs endpoints (clubs/+server.ts, clubs/[id], clubs/[id]/roles) are used only on web (web/src/routes/club/[id]/+page.svelte, me/+page.svelte). Nothing in ios/SomosSports or android/.../java calls '/clubs'.
- **Fix:** Port the club overview and role assignment screens to iOS and Android, or say in the apps that it's web-only.
- **Checked:** A grep for '/clubs' in ios/SomosSports and android/app/src/main/java returns nothing. Club creation, the club overview and role management exist only on web.

### The 'RSVP reminders' setting is shown but no reminder is ever sent — ✅ Fixed
*Teams, schedule and travel · RSVPs · server, web, ios, android*

- **What happens:** A coach relies on 'reminders' to chase families who haven't replied. Families with the toggle on are never reminded, so the yes/no counts stay low.
- **Where:** notify.ts:15 defines kind 'rsvp_reminder' and notify.ts:64 maps it to notify_reminders. The setting is shown (web settings/+page.svelte:141) and saved (households.ts:361). Nothing in web/src/lib/server ever sends a notice of kind 'rsvp_reminder', and hooks.server.ts:18-19 schedules only payment reminders.
- **Fix:** Add an hourly job that reminds guardians or teens without an RSVP for events in the next 24-48h (once per event), or remove the toggle.
- **Checked:** 'rsvp_reminder' appears only in the type (notify.ts:15), the preference mapping (notify.ts:64) and a web notification icon. No server code sends that kind; the notice kinds found in the server include form_reminder and payment but no RSVP reminder. hooks.server.ts schedules only payment, org-fee, payout, stream and purge jobs. The settings toggle (settings/+page.svelte:141) has no effect.

### A club director or scheduler gets an error from 'Remind who hasn't signed' (chat post on by default) after the reminders were already sent, so retrying spams families — ✅ Fixed
*Chat, notifications and Needs you · Form reminders · server, web, ios, android*

- **What happens:** A club director opens a team's waiver form and taps 'Remind who hasn't signed', leaving 'Also post in the parents chat' checked. They see the error 'Conversation not found'. Every unsigned family has already been notified. The director retries and families get duplicate reminders, and nothing is ever posted in chat.
- **Where:** canManageForm allows club access through canManageSchedule (forms.ts:51, policy.ts:139-141). remindForm sends every notification first (forms.ts:255-264). Then, with chat:true, it calls sendMessage(user, room.id, ...) (forms.ts:271), which calls requireChannel. Team channel members are only staff, guardians and players (chat.ts:202-218), so a club director is not a member and gets 404 'Conversation not found'. The web defaults alsoChat to true (routes/forms/[id]/+page.svelte:45). iOS (PaymentsViews.swift:184) and Android (Money.kt:165) send chat too. A scratch test confirmed: director reminder returned 'Conversation not found' after 15 form_reminder notifications had been written.
- **Fix:** Post the chat reminder as a system or staff message without the membership check (or only offer the chat option to channel members), do it before or inside the same unit as notifications, and return a partial result instead of throwing.
- **Checked:** canManageForm -> canManageSchedule, which allows teamAccess 'club' (policy.ts:139-141). remindForm sends all notifications (forms.ts:255-264) and only then calls sendMessage (271). sendMessage -> requireChannel, and teamChannelMembers (chat.ts:202-218) is staff, guardians and player logins only, so a club director gets 404 'Conversation not found' after notifying everyone. Web defaults alsoChat=true (forms/[id]/+page.svelte:45). iOS PaymentsViews.swift:184 and Android Money.kt:165 also send chat. A retry re-notifies everyone. Rated medium because only the club-role path is affected, not team staff.

### A coach removed from a team keeps private conversations with that team's teens and can keep messaging them — ✅ Fixed
*Chat, notifications and Needs you · Private messages / minors safeguarding · server*

- **What happens:** A club removes a coach over a safeguarding concern. The coach still has the private conversation with a 15-year-old player (with guardians copied), can keep sending messages and attachments, and it keeps notifying the teen.
- **Where:** createDirect only checks contacts() when the conversation is created (chat.ts:541-545). Afterwards, membership of a direct channel is just channel_members (chat.ts:244-245). sendMessage re-checks guardian copies (chat.ts:631-637) but never checks that the participants still share a team. Removing team_staff does not touch existing direct channels.
- **Fix:** In sendMessage (and createDirect reuse), require that each non-guardian member is still a contact of the sender. Otherwise make the channel read-only with a notice. Optionally add a system message when someone leaves the team.
- **Checked:** contacts() is checked only in createDirect (chat.ts:541-545). For a direct channel, channelMemberIds reads channel_members (245). canPost (264-268) only checks canMessage and announcements. sendMessage re-adds guardian copies but never re-checks a shared team. teams.ts:266 deletes team_staff without touching channel_members. Mitigated because guardians stay copied, so medium is right.

### Older messages are unreachable on every platform: clients load only the latest 100 and none ever pages back — ✅ Fixed
*Chat, notifications and Needs you · Chat history · web, ios, android*

- **What happens:** In an active team chat with 300 messages, a parent scrolls up to find the field address the coach posted two weeks ago. The view stops at message 100 and there is no way to load earlier ones. The info screen lists links and files, but not ordinary text.
- **Where:** The API supports ?before=seq (routes/api/v1/channels/[id]/messages/+server.ts:5-11), but grep finds no `before=` in any client. Web loads `/messages?limit=100` (routes/chat/[id]/+page.ts) and has no load-more. iOS uses `?limit=100` and then only `after=` (Features/Chat/ChatViews.swift:457, 465). Android does the same (ui/screens/Chat.kt:336, 347). The offline cache keeps 150 (ios Core/LocalCache.swift:37, android data/LocalCache.kt:48).
- **Fix:** Add load-older on scroll to top on all three platforms, using `before=<oldest seq>`.
- **Checked:** The API supports before (messages/+server.ts:5-11). Web chat/[id]/+page.ts loads ?limit=100 only, and the page has no paging. iOS ChatViews.swift:455 uses ?limit=100, and 466 uses only after=. Android Chat.kt:336/347 is the same. No 'before=' appears in any client.

### Messages that arrive while the web EventSource reconnects are never fetched — ✅ Fixed
*Chat, notifications and Needs you · SSE live updates (web) · web, server*

- **What happens:** A coach leaves the chat tab open, the laptop sleeps or Wi-Fi drops for a minute, and EventSource reconnects on its own. Messages posted during the gap never appear, while new ones do, so the thread reads out of order with holes until a reload. The chat list unread count may also be cleared by markRead on the next message.
- **Where:** The stream endpoint emits only `event: message` with no `id:` field and cannot replay from Last-Event-ID (routes/api/v1/channels/[id]/stream/+server.ts:12). The web page listens only for 'message' and has no 'open'/'error' handler that backfills with `?after=` (routes/chat/[id]/+page.svelte:71-83). Messages are added only from the live stream or your own send.
- **Fix:** Send `id: <seq>` on each event and support Last-Event-ID on the server. Or, on the client, call `/messages?after=<last seq>` on every EventSource 'open' after the first.
- **Checked:** stream/+server.ts writes only 'event: message' with no id: and does no replay. chat/[id]/+page.svelte:71-83 listens only for 'message' and has no open or error handler that backfills with after=. Messages sent during a reconnect gap are missed until a reload, and markRead on the next message advances past them.

### On iOS and Android, tapping join-request, team-registration and free-agent items in Needs you never opens the team or league page — ✅ Fixed
*Chat, notifications and Needs you · Needs you (mobile) · ios, android*

- **What happens:** A coach sees '2 families want to join' in Needs you on Android, taps Open from the Me tab, and nothing happens. From Today it lands on Me, with no path to the team's pending requests. A league admin with '3 teams want in' also lands on Me.
- **Where:** The server gives each item an href, e.g. `/teams/${team_id}` for join_request and `/orgs/${org_id}` for registration and free_agent (roles.ts:155, 177, 183). Web follows it. iOS has no case for these kinds and falls to `default: Button("Open in Me") { model.selectedTab = .me }` (Features/Today/TodayView.swift:507-508). Android Today maps `else -> onMe()` (ui/screens/Today.kt:110). Android Me's NeedsSheet has no branch at all, so 'Open' just closes the sheet (ui/screens/Me.kt:95-103). On iOS, 'report' only switches to the Chat tab and does not open ReportsView (TodayView.swift:505-506). On Android, rsvp and payment items fall to the same no-op branch in the Me sheet, but they have their own inline buttons there.
- **Fix:** Route by `n.href` through AppLink(path:) and routeForPath (which already handle /teams/ID), add /orgs/ID support, and send 'report' straight to the Reported messages screen.
- **Checked:** roles.ts sets href /teams/{id} for join_request and /orgs/{id} for registration and free_agent. iOS TodayView.swift has no case for those kinds, so they fall to default 'Open in Me' (507-508), and 'report' only switches to the Chat tab (505-506). Android Today.kt uses else -> onMe(). Android Me.kt NeedsSheet's when has no else, so unmatched kinds only dismiss the sheet.

### Android truncates dollar amounts to cents, so $19.99 becomes $19.98 — ✅ Fixed
*Payments, forms and ticketing · Dues and league fees on Android · android*

- **What happens:** A coach on Android asks for $19.99 dues. Every family is charged on a $19.98 price, and the team is short one cent per player. Division fees and trip costs entered on Android are off the same way.
- **Where:** Money.kt:286 `(it * 100).toInt()` for team dues and split costs, Extras.kt:631 for the division registration fee, and Travel.kt:456 `.toLong()` for trip costs. 19.99*100 = 1998.999... gives 1998; 0.29 gives 28; 4.35 gives 434. The same app rounds correctly elsewhere (Tickets.kt:307 and Extras.kt:702 use Math.round), as do iOS (`.rounded()`) and web.
- **Fix:** Use Math.round(it * 100) (or BigDecimal) at these three call sites, ideally through one shared cents() helper.
- **Checked:** Money.kt:286 and Extras.kt:631 use (it*100).toInt(), and Travel.kt:456 uses .toLong(). Extras.kt:703 uses Math.round, which shows the inconsistency. Since 19.99*100 = 1998.999..., the result truncates to 1998. The error is real but only a cent per line, so medium rather than high.

### GET /charges/:id shows every family's line (names, children's first names, paid/due) to any family on the charge — ✅ Fixed
*Payments, forms and ticketing · Charge detail API · server*

- **What happens:** A parent calls /api/v1/charges/<id> for their team's dues (the id is in /teams/:id/charges) and gets the list of which other families and children have or haven't paid.
- **Where:** getCharge (payments.ts:340-344) checks access, then returns chargeDto with all lines unfiltered: payer household name, playerName, status and amount. teamCharges filters lines to the caller's household for non-staff (payments.ts:236), but getCharge doesn't. The access check also passes for any user with a null householdId on team-payer (registration) lines, because l.householdId === user.householdId is null === null (payments.ts:342).
- **Fix:** For non-managers, filter lines to the caller's household (or payable lines), as teamCharges does, and don't match when user.householdId is null.
- **Checked:** getCharge (payments.ts:340-344) returns chargeDto with every line: payer household name, playerName, status and amount (toLine, payments.ts:157-174). teamCharges filters lines for non-staff (payments.ts:236), but getCharge does not. For team-payer lines, l.householdId null === user.householdId null lets any user without a household pass, given a charge id.

### The server lets staff reopen or overwrite a card-paid line, so the family can be charged again — ✅ Fixed
*Payments, forms and ticketing · Mark paid, waived or due · server*

- **What happens:** A stale or older client, or a direct API call, sends PATCH /payments/<card-paid line> {status:'due'}. The family gets 'Due' again and pays a second time. The first card payment's payout transfer stays sent.
- **Where:** markLine (payments.ts:353-361) updates status with no check on the current status or method. 'due' on a card line clears it and opens it for a new checkout. 'paid' rewrites method 'card' to 'cash', after which deleteCharge's card check (payments.ts:368) no longer blocks deletion and amountFor shows the price instead of the amount paid. Only the clients hide Undo for card lines (TeamExtras.swift:170, Money.kt:230, TeamExtras.svelte:124).
- **Fix:** Refuse changes to lines with method card or test (point to the refund flow instead), and allow 'paid' and 'waived' only from 'due'.
- **Checked:** markLine (payments.ts:353-361) never checks the current status or method. 'due' clears a card-paid line so it can be paid again, while its payout_transfer stays. 'paid' rewrites the method to 'cash', after which deleteCharge's card check (payments.ts:368) no longer blocks deletion. The guard lives only in the clients. This needs a coach or manager on a stale client or a direct API call, so medium.

### The apps cancel an order still pending about 7.5s after checkout closes, which can release seats the buyer has paid for — ✅ Fixed
*Payments, forms and ticketing · Ticket purchase on iOS and Android · ios, android*

- **What happens:** A buyer pays (3-D Secure, or a slow webhook) and closes the Safari sheet before the success page confirms, or on Android switches back to the app to check something while the browser checkout is still open. The app cancels the order, the seats go back on sale, and on a busy event someone else takes them. The buyer is charged but gets no seats until staff refund them by hand.
- **Where:** iOS afterCheckout (TicketViews.swift:717-731) runs when the SafariView is dismissed. Android afterCheckout (Tickets.kt:540-551) runs on any ON_RESUME while awaiting (Tickets.kt:556), including the user simply switching back to the app mid-checkout. Both poll 5 times, 1.5s apart, then DELETE the order. cancelOrder tries to expire the session and ignores errors, then releases the seats (tickets.ts:825-831). If payment then lands, markOrderPaid only gets back seats nobody else took, and asks staff for a manual refund (tickets.ts:678-696).
- **Fix:** Don't DELETE on a timer. Leave the hold to expire with the Stripe session, or cancel only on an explicit Cancel, or after confirming with Stripe that the session is still open (call confirmOrder with the session id).
- **Checked:** iOS (TicketViews.swift:718-731) and Android (Tickets.kt:540-551, triggered by ON_RESUME at :556) poll GET 5 times, 1.5 s apart, without a session id, so confirmOrder never asks Stripe. Then they send DELETE. cancelOrder ignores a failed expire (tickets.ts:828) and releases the seats. A late webhook then hits markOrderPaid, which re-sells only seats nobody else took and asks for a manual refund (tickets.ts:678-696). On Android, mid-checkout resumes mostly just expire an unpaid session. The charged-but-no-seats case needs a slow webhook.

### Every org role, including scanners, can see all buyers' names, emails and order totals — ✅ Fixed
*Payments, forms and ticketing · Ticket sales staff view · server, web, ios, android*

- **What happens:** A volunteer added as a scanner for one game opens the event and gets every buyer's email address.
- **Where:** ticketEventDetail calls staff(user, org, false), which only needs any org role (tickets.ts:68-71,242). It returns up to 500 orders with buyerName and buyerEmail (tickets.ts:249-265). Scanners (often gate volunteers) and scheduler or ref_coordinator roles reach it through GET /ticket-events/:id.
- **Fix:** Return orders and buyer emails only when canTicket(roles). Scanners need only counts and the scan log.
- **Checked:** ticketEventDetail calls staff(user, org, false), which accepts any org role (tickets.ts:68-71, 242). It returns up to 500 orders with buyerName and buyerEmail (tickets.ts:249-265). Separate canScan and canTicket flags exist, but they don't restrict this data.

### Deleting a form, a player or the last guardian's account permanently erases signed waivers and paid-dues records — ✅ Fixed
*Payments, forms and ticketing · Forms, payment records and account deletion · server, web, ios, android*

- **What happens:** A manager deletes a waiver form by mistake, and every family's signature is gone with no undo. Or a parent deletes their account mid-season, and the team's record of their paid dues and signed medical form vanishes from the coach's totals.
- **Where:** deleteForm deletes the row (forms.ts:144-149), and form_responses cascade (schema.ts:664). removePlayer (households.ts:159-161) and deleteAccount for the last guardian (accounts.ts:213-215) delete players and households, cascading to form_responses (schema.ts:665) and payments (schema.ts:606), cash-paid and card-paid lines included. deleteCharge only blocks on card payments, so lines recorded as cash are deleted (payments.ts:368-370).
- **Fix:** Soft-delete or archive forms with responses, and require confirmation. Keep payments and form_responses when a household or player is removed, using SET NULL with snapshot names instead of CASCADE.
- **Checked:** Partly overstated. deleteForm removes the row (forms.ts:144-149) and form_responses cascade (schema.ts:664). removePlayer cascades form_responses (schema.ts:665), but payments.player_id is ON DELETE SET NULL (schema.ts:608), so removing a player does not delete payment lines. Last-guardian deleteAccount deletes the household (accounts.ts:215), which cascades payments (schema.ts:606), card-paid lines included. deleteCharge blocks only card lines (payments.ts:368). Some of this deletion may be intended privacy behaviour.

### Due dates in payment notifications are formatted in UTC, so US families see the day after the due date — ✅ Fixed
*Payments, forms and ticketing · Payment notifications and reminders · server, ios*

- **What happens:** A coach sets dues due Dec 1. Every family's notification says 'due Dec 2', and the reminder says 'Overdue' early on Dec 2 UTC while US families still see Dec 1.
- **Where:** dayIn (payments.ts:304) and day (payments.ts:302) call toLocaleDateString with no timeZone, on a UTC server. Web and Android send due at 23:59 local time (TeamExtras.svelte:38, Money.kt:287), which is the next day in UTC for every US zone. These dates go into the creation notice (payments.ts:296) and reminders (payments.ts:491). iOS instead sends the picker's current time of day (TeamExtras.swift:104,137), so iOS-created dues go overdue mid-day: a parity gap.
- **Fix:** Store due dates as a date-only value, or format with the team's timezone (the teams.timezone column already exists). Have iOS send end of the chosen local day, like the other clients.
- **Checked:** day and dayIn (payments.ts:302-304) call toLocaleDateString with no timeZone, and no TZ is set. Web (TeamExtras.svelte:38) and Android (Money.kt:288) send 23:59 local, which is the next day in UTC for US zones. These dates feed the creation notice (payments.ts:296) and reminders (payments.ts:491). I did not verify the iOS time-of-day difference in detail.

### Deleting a venue, section or seat with any ticket history fails with a generic 500 error — ✅ Fixed
*Payments, forms and ticketing · Venues and seating charts · server, web, ios, android*

- **What happens:** After one sale (or even an abandoned checkout), staff redraw a section and drop a row, or delete an old venue. They get 'Something went wrong' with no explanation.
- **Where:** ticket_events.venue_id, ticket_items.section_id and ticket_items.seat_id are ON DELETE RESTRICT (schema.ts:1026,1092-1093). deleteVenue (venues.ts:168-172), deleteSection (venues.ts:306-311) and setSeats' removal of 'gone' seats (venues.ts:347-351) delete with no pre-check. The api wrapper maps only 23505 (api.ts:44), so a 23503 FK error comes back as an unhandled 500. Released or expired holds also count, so a section that ever had a hold can never have seats removed.
- **Fix:** Check for ticket_items and ticket_events first and return a clear 400 ('Seats in this section have tickets; ...'), and ignore released or expired items, or archive instead of deleting.
- **Checked:** ticket_events.venue_id and ticket_items.section_id/seat_id are ON DELETE RESTRICT (schema.ts:1026, 1092-1093), and no later migration changes them. deleteVenue (venues.ts:168-172), deleteSection (venues.ts:306-311) and the setSeats 'gone' delete (venues.ts:347-351) have no pre-check. The api wrapper maps only 23505 (api.ts:43-46), so a 23503 becomes a 500 'Something went wrong'. Released items still reference seats. Even a draft event blocks deleting its venue.

### Either team's coach can set the official league result alone and overwrite the other team's score — ✅ Fixed
*Leagues, refs, subbing and media · League scores / bracket · server, web, ios, android*

- **What happens:** Verified in the in-memory DB with a round robin of AA vs BB. BB's coach is live-scoring 3-2. AA's coach sets 9-0 final on AA's event. The match becomes final 9-0 with AA as winner, BB's score row is overwritten to 0-9 final, and standings show AA with 3 points. BB cannot dispute it from the app; only org staff can re-enter it via /matches/:id/score. That fixes matches but not either team's game_scores, so the team records in teamStats and pastGames stay wrong.
- **Where:** web/src/lib/server/scores.ts:198-223 goFinal(): when any keeper (canKeep at :51-56 covers team staff, a scorekeeper parent, or a ref with status 'requested') sets status 'final' on their team's copy of a league event, it calls finish(e.match_id, ...) (orgs.ts:485). That sets matches.status='final', the winner and the scores, and advances the winner. It then upserts the OTHER team's game_scores row with ON CONFLICT DO UPDATE ... status='final' (:212-222). No org approval or agreement from the other side is needed. orgs.ts:497 recordScore is restricted to org staff, but this path bypasses that. Once the match is final, the other team reopening and re-finalizing does nothing, because of the m.status !== 'final' guard at :205.
- **Fix:** Don't write the match result from a team-side final. Record it as a 'reported' result that org staff confirm, or require both teams' finals to agree. Never overwrite the other team's game_scores. When org staff record a score, sync it to both teams' game_scores.
- **Checked:** scores.ts:51-56 canKeep lets team staff, a scorekeeper or a ref keep score. goFinal (:198-223) calls finish() and then upserts the other team's game_scores row with status='final' (ON CONFLICT DO UPDATE). There is no agreement step, and the m.status !== 'final' guard means whoever finalizes first wins. Org staff can correct the result via recordScore (orgs.ts:497), which mitigates it, but that path never touches game_scores, so team records stay wrong. It looks like an intentional 'home reports' design but has no dispute path. Medium, not high.

### Ticket scanners and ticketing staff see minors in free-agent lists and can assign or remove league refs — ✅ Fixed
*Leagues, refs, subbing and media · Organizations / org roles · server, web, ios, android*

- **What happens:** An org adds a gate volunteer as 'scanner' to check tickets. In org mode Today they see '3 players need a team' with each kid's full name, age and the parent's note. Via the API they can also assign or cancel refs on any league game.
- **Where:** web/src/lib/server/roles.ts:432-437 requireOrgMember allows any org role. orgToday (:463,472) returns every waiting free agent via toFa, which includes the player's full name, age and note (:273-289). divisionFreeAgents (:335) also only checks `(await orgRoles(...)).length`. refs.ts:71-72 canPlaceRefs returns the org for ANY org role (`roles.length ? org.org_id : false`), so the 'scanner' and 'ticketing' roles (orgs.ts:26) can place and remove refs on league matches. That differs from requireOrg's admin/scheduler default and the ref_coordinator role.
- **Fix:** Restrict free-agent data and orgToday's registration, free-agent and unpaid sections to admin and scheduler. Limit canPlaceRefs to admin, scheduler and ref_coordinator.
- **Checked:** requireOrgMember (roles.ts:432-437) accepts any org role. orgToday returns waiting free agents through toFa (name, age, note), and divisionFreeAgents (:335) checks only that the caller has some role. canPlaceRefs (refs.ts:71-72) returns the org for any role, and removeRef (:140-145) uses it too, so scanner and ticketing staff can assign or cancel refs.

### Registration fees stay due after a team withdraws or is declined; acceptance ignores the team cap and whether the division is already scheduled — ✅ Fixed
*Leagues, refs, subbing and media · Division registration fees · server*

- **What happens:** A coach's team is accepted into a $300 division, then the coach withdraws before the schedule is made. The coach still sees a $300 registration fee 'Pay it from Me → Payments', and the org's unpaid total includes it. Separately, max_teams=8 with 10 pending: the org can accept all 10.
- **Where:** web/src/lib/server/orgs.ts:337-344 withdrawTeam deletes the division_teams row only. The payments line created by chargeRegistration (payments.ts:307-330) stays 'due' and still counts in orgUnpaid (payments.ts:507-512). orgs.ts:346-359 decideRegistration: (a) 'decline' on an already-accepted, charged team leaves the charge; (b) 'accept' doesn't check that matches already exist (unlike registerTeam :316 and withdrawTeam :341), so a team is charged for a division it will never be scheduled in; (c) it doesn't check max_teams. registerTeam (:319-321) only counts already-accepted teams, so with several pending registrations the org can accept past the cap.
- **Fix:** On withdraw or decline, void or waive any unpaid registration line for that team, and surface paid ones for a refund. In decideRegistration, reject 'accept' once the division is scheduled or when accepted count >= max_teams.
- **Checked:** withdrawTeam (orgs.ts:337-344) deletes only the division_teams row. decideRegistration (:346-359) neither voids the charge on decline nor checks matches or max_teams on accept. chargeRegistration (payments.ts:307-330) creates a 'due' line that orgUnpaid counts. An organizer can waive a line by hand (payments.ts:352-358), which softens it, but nothing does it automatically.

### The weekly schedule generator shifts games an hour across a daylight-saving change — ✅ Fixed
*Leagues, refs, subbing and media · League scheduling · server*

- **What happens:** A fall round robin starts Sat Oct 31 2026 at 9:00 PDT with 7 days between rounds. Every game from Nov 7 on (after DST ends Nov 1) lands at 8:00 PST on every family's calendar and every ref's assignment. Spring leagues shift the other way.
- **Where:** web/src/lib/server/orgs.ts:393-395: `const start = first + (round - 1) * dayGap * 86_400_000 + slot * (...)`, which is fixed 24-hour multiples in UTC milliseconds with no time zone.
- **Fix:** Compute each round in the league or team time zone (add calendar days to the local date and time, then convert to UTC). The client could send the time zone, or the org or venue could store one.
- **Checked:** orgs.ts:393-395 computes each start as first + round*dayGap*86_400_000 ms in UTC, with no time-zone handling. Rounds after a DST change shift by an hour of local time.

### Coaches are offered 'Request a ref' on league games but the server always refuses; the org can't remove a ref from a league game — ✅ Fixed
*Leagues, refs, subbing and media · Refs · server, web, ios, android*

- **What happens:** A coach opens their league game, taps Request a ref, picks one, and gets an error. The org asked a ref who declined or no-showed and wants to replace or remove them. There is no remove action, so the old ref stays listed until they decline.
- **Where:** Web lib/components/EventExtras.svelte:56, iOS Features/Schedule/EventExtras.swift:107,194-196 and Android ui/screens/Extras.kt:151,164 show 'Request a ref' whenever event.canManage and send matchId for league events. refs.ts:64-73 canPlaceRefs for a matchId requires an org role, so the coach gets 403 'Only the organization or the team’s coaches can add refs', a confusing message for a coach. The org side gives no way to remove a ref: the match DTO's refs (orgs.ts:303) carry no assignment id, and web orgs/[id]/+page.svelte:241-262 and iOS OrgViews.swift:398-436 only offer Assign/Ask.
- **Fix:** Hide 'Request a ref' on match-linked events for non-org users, or show a 'refs are assigned by the league' note. Include the assignment id in Match.refs and add a remove action on the org pages for all three platforms.
- **Checked:** EventExtras.svelte:56, EventExtras.swift:107,194-196 and Extras.kt:151,164 show 'Request a ref' when canManage and send matchId. canPlaceRefs (refs.ts:64-73) requires an org role for matches, so a coach gets 403. A coach's remove (DELETE /refs/assignments) on a league game fails the same way. The match DTO refs (orgs.ts:303) carry no assignment id, so the org UI has no way to remove a ref.

### Org staff management is web-only, and staff can never be removed — ✅ Fixed
*Leagues, refs, subbing and media · Org staff · web, ios, android, server*

- **What happens:** An org admin on iPhone or Android can't add a scheduler or scanner. On any platform, a departed admin, scheduler or scanner keeps access forever: org Today, free agents, refs, score entry and ticketing.
- **Where:** POST /orgs/:id/staff is used only in web/src/routes/orgs/[id]/+page.svelte:285; a grep of ios/SomosSports and android shows no '/staff' call. No DELETE route or DELETE FROM org_roles exists anywhere in web/src/lib/server (orgs.ts:137-145 addOrgRole only inserts).
- **Fix:** Add a remove-staff endpoint (guarding the last admin) and staff add/remove screens on iOS and Android.
- **Checked:** grep finds no '/staff' call in ios/SomosSports or android/app/src/main/java. The staff route is POST-only, and there is no DELETE FROM org_roles in web/src/lib/server. addOrgRole (orgs.ts:137-145) only inserts, so staff can't be removed on any platform.

### Any adult on the team can post a clip of other families' kids publicly, with no coach or family control — ✅ Fixed
*Leagues, refs, subbing and media · Clips and highlights · server, web, ios, android*

- **What happens:** One parent cuts a 3-minute clip of the U10 game and posts it publicly to their profile. Other families' children are now on a public page, and no one else on the team is told or asked.
- **Where:** web/src/lib/server/streams.ts:402-411 createPost only requires teamAccess and that the poster is an adult for 'public'. Any clip from the team's game video, cut by anyone (createClip :325-350), can be made public. canSeeClip (:363-370) then serves it to anyone, signed-in or not. No team setting or affected-family consent exists, and coaches have no view of posts made from their team's video (only deleteClip, which cascades).
- **Fix:** Add a team-level setting (default off) for public clip posts. Notify the coach when a team clip goes public and let staff remove it. Consider allowing public posts only of clips tagged to the poster's own player.
- **Checked:** streams.ts:402-411 createPost requires only teamAccess plus an adult account for public posts. canSeeClip (:363-370) serves any clip with a public post to anyone, including signed-out viewers. There is no team setting or consent check. Kid profiles are hidden (:466), but kids shown in the clip are not protected.

## Low (11)

### On iOS and Android, a team invite code entered at sign-up is silently ignored — ✅ Fixed
*Accounts, families and privacy · Sign-up with an invite code (mobile) · ios, android*

- **What happens:** A parent types their coach's team code into 'Invite code (optional)' while signing up on a phone. The account is created but they are not taken to join the team and nothing says the code wasn't used.
- **Where:** The server only redeems team_staff and household invites at sign-up (accounts.ts:64-67). Web routes a team_family invite to /join/<code> afterwards (signup/+page.svelte:27). iOS LoginView.swift:202 just dismisses, and Android AppViewModel.kt:90-95 just saves the token. Neither carries the team code forward.
- **Fix:** After sign-up, if the code previews as team_family, open the Join flow with it (iOS pendingJoinCode, Android pendingRoute "join/CODE").
- **Checked:** The server redeems only team_staff and household invites at signup (accounts.ts:64-67). Web goes on to /join/<code> for team_family (signup/+page.svelte:27). iOS LoginView.swift:198-206 just dismisses after model.signup, and Android AppViewModel.kt:90-95 just calls finishAuth. Neither carries a team code forward or says it was unused.

### A player removed from the roster stays booked in carpool seats — ✅ Fixed
*Teams, schedule and travel · Carpools / roster removal · server*

- **What happens:** A kid leaves the team. For future games, their name still shows in another parent's car and blocks a seat that only the driver can clear.
- **Where:** removeFromRoster (teams.ts:256-260) deletes only the roster row. ridesFor (events.ts:672-700) lists ride_passengers without checking the roster, so the removed child still appears and uses a seat (seatsLeft). That family has lost team access, so leaveRide's requireEvent (events.ts:765) fails and they can't free the seat.
- **Fix:** When a player is removed, delete their ride_passengers (and RSVPs) for that team's future events.
- **Checked:** removeFromRoster (teams.ts:256-260) deletes only the roster row. ridesFor (events.ts:672-700) lists ride_passengers with no roster check, and seatsLeft counts them. leaveRide (events.ts:762-769) calls requireEvent first, which fails for a family that no longer has team access. The driver can still remove the passenger. Rare and low impact.

### Web Today uses the server's time zone for 'today' on first load, and web and Android treat a DST day as 24 hours — ✅ Fixed
*Teams, schedule and travel · Today screen · web, android*

- **What happens:** A Pacific user opening /today from a notification at 9am sees events from yesterday 4pm to today 4pm. This evening's practice is missing until the page reloads 30s later. On the fall-back DST day, Android's Today misses events in the last hour of the day.
- **Where:** web/src/routes/today/+page.ts:5-9 runs in SSR (no ssr=false anywhere) and uses new Date().setHours(0) + 86400000, i.e. the server's midnight (UTC on Railway). It's only fixed by the 30s invalidateAll (+page.svelte:127). Android Today.kt:83 uses start.plusSeconds(86400). iOS uses Calendar.date(byAdding: .day) correctly (TodayView.swift:370-371).
- **Fix:** Compute the day range only in the browser (skip it in SSR, or let the server fall back when from/to are missing). Use calendar-day arithmetic, not +24h, on web and Android.
- **Checked:** The web half is mostly refuted. today/+page.ts is a universal load, which SvelteKit runs again in the browser during hydration. The browser-computed from/to gives a different URL, so the server-rendered response is not reused and the data is refetched right away in local time. The wrong window shows only briefly before hydration, not for 30 seconds. The Android half is real: Today.kt:83 uses start.plusSeconds(86400), so on the fall-back day the last hour is dropped (and on spring-forward day an hour of tomorrow is included). Minor.

### There is no way to invite a team manager: every staff invite makes the person a coach — ✅ Fixed
*Teams, schedule and travel · Staff invites · server, web, ios, android*

- **What happens:** A coach invites the team parent who handles logistics as a manager. They join and show as 'coach' in the staff list, the team chat announcement and roster PDF headers.
- **Where:** teams.ts:201 and :243 always create the staff invite with role 'coach', and acceptInvite posts '{name} joined as coach' (teams.ts:306-307). No API or UI chooses 'manager'; that role exists only for the person who creates the team (createTeam input.role).
- **Fix:** Let rotateInvite and createInvite take role coach or manager and show both codes, or add a role change on the staff list.
- **Checked:** createTeam (teams.ts:201) and rotateInvite (teams.ts:243) always create staff invites with role 'coach'. The invites API takes only kind (invites/+server.ts). acceptInvite posts 'joined as coach'. 'manager' can only be set by the person who creates the team (teams.ts:168/176). It is a label difference only, since both roles get the same permissions.

### Payout notification paths (/orgs/ID, /club/ID) are not handled by AppLink, routeForPath or the universal-link list, so tapping does nothing useful — ✅ Fixed
*Chat, notifications and Needs you · Push / in-app links · ios, android, server*

- **What happens:** A club owner gets 'Payout sent' or 'Payout returned' on the phone. Tapping it just opens the app wherever it was, not the club's payouts. A moderator tapping 'A message was reported' isn't taken to Reported messages.
- **Where:** payouts.ts:78 `PAGE = { org: '/orgs/', club: '/club/', team: '/teams/' }`, used as the notify path at payouts.ts:193 and 343. APP_PATHS has no /orgs/ or /club/ (applinks.ts:13). iOS AppLink.init(path:) returns nil for both (Features/Links/AppLinks.swift:24-37), and AppModel.open(pushUserInfo:) then falls through to channelId/eventId, which are absent (Core/AppModel.swift:236-245). Android routeForPath returns null (ui/screens/ChatAttachments.kt:155-170), so MainActivity sets no route (MainActivity.kt:43-48). Safety report notifications carry no path at all (chat.ts:708-712), so they open nothing on any platform (web href '#', routes/notifications/+page.svelte:23).
- **Fix:** Add org and club cases (and a /chat/reports path) to AppLink, routeForPath and APP_PATHS, and give safety notices `path: '/chat/reports'`.
- **Checked:** payouts.ts:78 PAGE uses /orgs/ and /club/, used at 193 and 343. APP_PATHS (applinks.ts:13) lacks both. iOS AppLink.init(path:) returns nil by default, and Android routeForPath returns null for else. reportMessage's notify has no path or channelId (chat.ts:708-712).

### Android 'Mark handled' hides the report even when the server call fails — ✅ Fixed
*Chat, notifications and Needs you · Message reports (Android) · android*

- **What happens:** A moderator is offline or the request fails. The report disappears from the list as if handled, comes back on the next open, and the moderator may assume it was dealt with.
- **Where:** ui/screens/Money.kt:582: `runCatching { vm.api.call("DELETE", "/reports/${r.id}") }; reports = reports?.filter { it.id != r.id }`. The failure is swallowed and the row is removed anyway. iOS (ChatViews.swift:675) and web (routes/chat/reports/+page.svelte:19-25) remove it only on success.
- **Fix:** Remove the row only in onSuccess and show error on failure, as iOS and web do.
- **Checked:** Money.kt:582: runCatching { DELETE } is followed by an unconditional filter that removes the row. iOS ChatViews.swift:675 removes the row only after a successful send and shows an error otherwise.

### Chat push titles, attachment previews, the guardian-copy system message and report notices are English-only — ✅ Fixed
*Chat, notifications and Needs you · Chat notifications / system messages · server*

- **What happens:** A Spanish-speaking parent gets a push titled 'Coach Sam · Thunder Team chat' with body '📷 Photo'. When a teen is DMed, the guardian sees 'Ana is copied on this conversation because it includes a player under 18.' in English.
- **Where:** In sendMessage, the label `${user.name} · ${c.team_name} ${c.name}` uses the raw stored room name ('Team chat', 'Parents'), and the preview strings '📷 Photo' and '📎 N files' are plain strings, not tl() (chat.ts:640-641). Compare attachmentSummary, which does translate (chat.ts:197-198). notify therefore uses locale 'en' (notify.ts:73,77). The createDirect system message is a hard-coded English sentence stored in the message body (chat.ts:567). The reportMessage body passes the English literal 'a private conversation' into tl() (chat.ts:711).
- **Fix:** Use tl() for the room name and previews in chat notices, store the system message as a translatable key (or translate it at read time), and translate the 'private conversation' argument.
- **Checked:** sendMessage (chat.ts:640-641) builds the label from the raw c.name and preview literals with no t or tl, so notify uses locale 'en'. createDirect (567) stores a hard-coded English system body, and web renders m.body as-is (chat/[id]/+page.svelte:154). The string is not in any i18n file. reportMessage passes the English literal 'a private conversation' as a tl argument (711).

### A single IP can keep hundreds of seats held without paying — ✅ Fixed
*Payments, forms and ticketing · Ticket holds · server*

- **What happens:** A scalper or prankster places 30 guest orders for 10 to 50 seats each and never pays, so a small venue shows sold out for most of every half hour.
- **Where:** The limit is 30 orders per IP per 15 min (ratelimit.ts:26), each up to max_per_order seats (default 10, up to 50, tickets.ts:234-237), held for 30 minutes (tickets.ts:36). Guest orders need only a name and any email (tickets.ts:499-502), and pending orders aren't capped per email or user.
- **Fix:** Cap concurrent pending orders per IP, email or user (for example 2), and count held seats per buyer against max_per_order.
- **Checked:** The only limit is tickets:<ip> at 30 per 15 min (orders/+server.ts:11, ratelimit.ts:26). max_per_order goes up to 50 (tickets.ts:236), holds last 30 min, and guests need only a name and email. There is no per-email or per-user cap on pending orders.

### Custom forms can only be made on web, and 'date' questions show as free text on iOS and Android — ✅ Partly fixed: date questions use a date picker on iOS and Android; making custom forms stays on web
*Payments, forms and ticketing · Forms on mobile · ios, android, web*

- **What happens:** A coach on a phone can't create the 'Uniform size / Birth certificate date' form they made on web, and parents on mobile type dates in any format.
- **Where:** Web has '+ Custom' with questions (TeamExtras.svelte:63-72,145). iOS (TeamExtras.swift:47-48) and Android (Money.kt:248-249) offer only Waiver and Medical. Server field types include 'date' (forms.ts:100). Web renders a date input (forms/[id]/+page.svelte:92), but iOS falls through to a plain TextField (PaymentsViews.swift:165) and Android to an OutlinedTextField (Money.kt:137).
- **Fix:** Add custom-form creation, and a DatePicker for 'date' fields, on iOS and Android.
- **Checked:** The custom-form parity gap is real: web has '+ Custom' (TeamExtras.svelte:63-72, 145), while iOS and Android offer only Waiver and Medical (Money.kt:248-249). The 'date' half is moot today. Web custom creates only type:'text' fields (TeamExtras.svelte:70), and the built-in templates use no date field (forms.ts:85-89), so no client can produce a date question.

### Signing up again resets a placed free agent to 'waiting'; a withdrawn sign-up can still be placed on a roster — ✅ Fixed
*Leagues, refs, subbing and media · Free agents · server*

- **What happens:** (1) A family already placed on Team A taps sign-up again, from another device or by double-submitting later. The org now sees them as needing a team while the kid is still on Team A's roster, and may place them on Team B too. (2) A parent withdraws while the organizer's list is still open. The organizer taps Place and the kid is added to a team roster and charged player fees anyway.
- **Where:** web/src/lib/server/roles.ts:309-312 signUpFreeAgent upserts with `ON CONFLICT (division_id, player_id) DO UPDATE SET status = 'waiting', ..., team_id = NULL` regardless of the current status, including 'placed'. roles.ts:340-350 placeFreeAgent never checks f.status, so a 'withdrawn' (or already 'placed') sign-up is inserted into the roster.
- **Fix:** In signUpFreeAgent, only reset rows that are 'withdrawn'; for 'placed', return a clear error. In placeFreeAgent, require status = 'waiting'.
- **Checked:** roles.ts:309-312 upsert resets status to 'waiting' and team_id to NULL even for 'placed' rows. placeFreeAgent (:340-350) never checks f.status. Both need either a repeat sign-up or a stale organizer list, so it's rarer than claimed, but the code allows both.

### Ref and sub notifications show game times in Pacific or UTC, not the team's time zone — ✅ Fixed
*Leagues, refs, subbing and media · Refs / subs notifications · server*

- **What happens:** A Denver league asks a ref to work a 7pm MT game, and the push says '6:00 PM'. A coach invites a sub for a Friday 6pm PT game, and the push says 'Sat'.
- **Where:** web/src/lib/server/refs.ts:123 formats the ref request or assignment time with a hard-coded `timeZone: 'America/Los_Angeles'`, although teams store a timezone (teams.ts:189). roles.ts:263 inviteSub uses `toLocaleDateString('en-US', ...)` with no timeZone (the server's UTC) and is English-only.
- **Fix:** Format with the team's (or league venue's) timezone and the recipient's locale, using the same Msg/joined pattern used elsewhere.
- **Checked:** refs.ts:123 hard-codes timeZone 'America/Los_Angeles'. roles.ts:263 uses toLocaleDateString('en-US') with no timeZone and no locale for the recipient.

## What the reviewers covered

**Accounts, families and privacy.** Walked on the server: sign-up, login, verify, reset and change password (auth.ts, accounts.ts and the auth routes); households, players, kid logins and the COPPA consent, confirm and revoke flow, plus teen activity (households.ts, consent routes); age tiers and guardian logic (policy.ts); roles onboarding and the setup checklist (roles.ts, layout redirect); account deletion and data export; player private profiles, photos, jerseys and shares (profiles.ts); recruiting share links and /r/[token] (recruiting.ts and the page loader); imports and family linking (imports.ts apply, auth and roster paths; links.ts in full; teams.ts acceptInvite and findInvite); locale.ts and email locale; rate limits on the auth and invite endpoints. On the clients I checked web Me, Family, Signup and Settings; iOS MeView, FamilyView, LoginView, AppModel and AppLinks; Android Me, Family, Auth, AppViewModel, MainActivity deep links and the manifest app links. I checked parity for kid-login gating on Me, consent UI, share links, photos, jerseys, export and delete. I confirmed two findings with a scratch node test against the in-memory DB, written in the session scratchpad with no repo files touched: payment lines are deleted when a link is accepted, and household invites can be reused by unverified sign-ups. Not covered in depth: importai.ts beyond its caps and input shaping (no review of prompt injection or of the spend-cap race), importparse.ts parsing edge cases, the web /teams/[id]/families page and the mobile FamilyLinks screens' UI states, offline and stale cache behaviour after a guardian is removed or consent revoked, the iOS and Android Welcome screens' role saving, the photo-serving route, sub availability and free-agent exposure of minors (noted that the server lets a teen self-list via setSubAvailability even though the UI hides it, but not reported), and DST or time-zone effects on ageOn (it uses UTC midnight).

**Teams, schedule and travel.** Walked on the server, end to end: teams (create, update, archive flag, listing), team invites and join codes (preview, accept, rotate), join requests (request, withdraw, decide), staff and club roles, roster edit and removal, events (list, scopes, create, update, cancel, restore, delete, conflicts, search), RSVPs, attendance, rides and carpools, drive time and geocoding, the Travel flag, trips (rooms, flights, itinerary, packing list, check-ins, charge, roster email), roster PDF field gating, calendar feeds (ICS build, rotate) and instant calendar sync on iOS and Android, the Today aggregation, and past games. Clients: compared which API paths web, iOS and Android call for every endpoint in scope. Read the web EventForm, Today, team page and TripCard. On iOS: TodayView drive times, LeaveAlerts, InstantSync, the trip costs section and team create. On Android: Teams detail, Schedule, Today, LeaveAlarm, InstantSync, the Travel costs section and sign-out. Did NOT get to: line-by-line review of the iOS and Android event detail, RSVP and offline cache behavior; the web /join flow UI; the trip editor date input on each platform (time zones for flights entered in another zone); the Discover listing UI; the ref and sub flows beyond how they affect event access; running the server tests. I did not run code for any finding; all are from reading code. Note: the working tree has iOS/Android moved to ios/SomosSports and android/.../com/siliwafer/somossports (old TeamLedger paths deleted, new ones untracked). I audited the new paths.

**Chat, notifications and Needs you.** Walked on the server: chat.ts (channel membership for team, parents, announcements, org and direct rooms; guardian-copy rules; attachments and signed URLs; info screen; delete, report, list and resolve reports; read state; unread), the chat API routes, the SSE stream route, notify.ts (preferences, feed storage, push outbox), push.ts (APNs/FCM payloads, retry, token drop), the devices route (cascade on session delete), notifications list and read, applinks.ts, roles.ts needsAnswer, and forms.ts remindForm. Clients: web chat layout, conversation and reports pages, notifications page, form remind UI; iOS ChatViews (list, conversation polling, reports, new message), LocalCache, AppLink, AppModel push routing, TodayView Needs-you actions; Android Chat.kt conversation and polling, LocalCache, routeForPath/inAppRoute, MainActivity push intent routing, Push.kt, Today/Me NeedsSheet routing, the reports screen in Money.kt. I confirmed the two report findings and the form-reminder failure with scratch tests against the in-memory seed. The tests were written only in the session scratchpad, not the repo. Not covered in depth: the ChatInfo/ChannelInfoView rendering details, the attachment pickers and readers on mobile, the iOS InstantSync and Android calendar re-sync triggered by pushes, the LeaveAlarm local notifications, contacts permission for club directors and org admins beyond the code read, and APNs/FCM delivery against real credentials. The Android sources now live under com/siliwafer/somossports (the old app/teamledger paths are deleted in the working tree).

**Payments, forms and ticketing.** Walked on the server, end to end: payments.ts (fee gross-up, team dues and expense split, league and org player registration fees, checkout, return-page confirm, webhook, reminders, mark paid/waive/undo, delete), payouts.ts (earnings, transfers, holds, refunds and reversals, Connect onboarding, ops view), tickets.ts (events, pricing tiers, public sale page, placing orders with seat/GA/type holds, Stripe Checkout, markOrderPaid and late-payment conflicts, cancel and confirm, buyer access tokens), ticketcodes.ts, ticketmail.ts (email and PDF), wallets.ts (Apple and Google passes), checkin.ts (scanning, undo, log), venues.ts (charts, sections, seats), and forms.ts (create, todos, submit, remind, status, eligibility). Also read the relevant API routes, schema cascades, the policy helpers (canRsvpFor, isGuardian, userTier), and the account, household and family-link deletion and merge paths as they touch payments and forms. Clients: iOS PaymentsViews (pay, form fill and sign), TeamExtras (dues, forms, charge detail), TicketViews (buy, checkout return, order and wallet), ScanViews (briefly), OrgViews (league waiver). Android Money.kt, Tickets.kt (buy and return), Extras.kt (fees, league waiver), and Travel.kt's money input only. Web TeamExtras, the payments return page, the ticket-event staff page and the org page. Not covered in depth: the venue chart editors and image upload UI on each client, scanner camera and offline behaviour on mobile, the payouts screens on iOS/Android/web, the trips/travel charge flow (only its Android cents conversion), the ops/staff UI, untranslated strings in i18n files, and Apple/Google pass validity on real devices. I ran no tests. The expires_at finding depends on Stripe enforcing its documented 30-minute minimum, which the repo never exercises against real Stripe.

**Leagues, refs, subbing and media.** I read the server code for orgs and leagues (orgs.ts), live scores and standings (scores.ts), refs (refs.ts), subs (subs.ts), free agents, sub availability and org mode Today/Schedule (roles.ts), Discover (discover.ts), and game video, markers, clips and profile posts (streams.ts, media token). I also read the matching API routes under web/src/routes/api/v1 and the schema for these tables. On the clients I checked the web org page (orgs/[id]/+page.svelte) and EventExtras.svelte, iOS OrgViews, EventExtras, OrgModeViews, RefsView and SubbingView, and Android Extras.kt and Roles.kt. For parity I grepped endpoint usage across all three platforms.

Two findings are confirmed by running throwaway tests in the scratchpad against the in-memory DB; nothing in the repo was changed:
- A bracket score correction leaves the next-round game on the wrong team's schedule.
- One coach going final writes the official league result and overwrites the other team's score.

Not covered in depth:
- The public league page (publicpages.ts) beyond a skim.
- The standings UI on each client.
- The live streaming provider paths (Cloudflare/WHIP) in media.ts.
- Offline/stale cache behavior on mobile for video URLs.
- The scouts/recruiting share links.
- The iOS/Android video and clip editor screens beyond endpoint parity.
- Pagination: Discover is capped at 100, open sub requests at 100, refs at 100, open leagues at 50. None of these lists can be paged; I did not test that further.
