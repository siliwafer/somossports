import SwiftUI

/// Section titles in lists: tracked caps with the count in blue ("YOUR TEAMS 3").
struct SectionHeading: View {
    let title: String
    var count: Int?
    init(_ title: String, count: Int? = nil) { self.title = title; self.count = count }
    var body: some View {
        SectionLabel(title, count: count)
            .textCase(nil)
            .padding(.leading, -4)
    }
}

/// What you are on a team, in plain words.
private func teamRoleLabel(_ access: String) -> String {
        switch access {
        case "staff": tr("You coach")
        case "club": tr("Club staff")
        case "player": tr("You play")
        default: tr("Family")
        }
}
extension Team { var roleLabel: String { teamRoleLabel(access) } }
extension TeamSummary { var roleLabel: String { teamRoleLabel(access) } }

/// A team in the list: an age tile in your kid's colour, the name in italic caps, the sport and season,
/// and which of your kids are on it with your role.
struct TeamRow: View {
    let team: TeamSummary
    let players: [Player]
    private var kids: [Player] { players.filter { team.myPlayerIds.contains($0.id) } }
    private var color: Color { Color(hex: kids.first?.color ?? team.color) }
    /// "U12" from the age group, else the sport's first letters.
    private var tileText: String {
        let age = (team.ageGroup ?? "").replacingOccurrences(of: " ", with: "")
        return (age.isEmpty ? String(Sport.of(team.sport).label.prefix(2)) : String(age.prefix(4))).uppercased()
    }

    var body: some View {
        HStack(spacing: 16) {
            Text(tileText)
                .font(Theme.heavy(20, relativeTo: .title3)).tracking(-0.4)
                .lineLimit(1).minimumScaleFactor(0.6)
                .foregroundStyle(color)
                .frame(width: 48, height: 48)
                .background(color.opacity(0.14), in: .rect(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(color.opacity(0.45), lineWidth: 1.5))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(team.name.uppercased()).font(Theme.heavy(22, relativeTo: .title3)).foregroundStyle(Theme.rule).lineLimit(2)
                Text([Sport.of(team.sport).label, team.season].joined(separator: " · "))
                    .font(.barlow(.subheadline)).foregroundStyle(Theme.muted)
                HStack(spacing: 8) {
                    ForEach(kids) { k in SlantTag(k.firstName, color: Color(hex: k.color)) }
                    SlantTag(team.roleLabel, plain: true)
                }
                .padding(.leading, 3).padding(.top, 3)
                if let n = team.pendingRequests, n > 0 {
                    Label(trn(n, "1 request to join", "{0} requests to join"), systemImage: "hand.raised.fill")
                        .font(.barlow(.caption, .bold)).foregroundStyle(Theme.accentText).padding(.top, 2)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 4)
    }
}

struct IdentifiedString: Identifiable { let value: String; var id: String { value } }

struct JoinTeamView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let code: String
    var onDone: () -> Void
    @State private var chosen: Set<String> = []
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section(header: Text(tr("Which of your players are on this team?"))) {
                    ForEach(model.household?.players ?? []) { p in
                        PickRow(on: chosen.contains(p.id)) {
                            if chosen.contains(p.id) { chosen.remove(p.id) } else { chosen.insert(p.id) }
                        } label: {
                            KidDot(hex: p.color); Text("\(p.firstName) \(p.lastName)")
                        }
                    }
                    if model.household?.players.isEmpty ?? true {
                        Text(tr("Add your kids on the Me tab first. Coaches can join with no players selected."))
                            .foregroundStyle(.secondary)
                    }
                }
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("Join {0}", code))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Join")) {
                        Task {
                            do {
                                let _: AcceptResult = try await model.api.send("POST", "/invites/accept", body: ["code": .string(code), "playerIds": JSONValue.array(chosen.map { .string($0) })])
                                try? await model.refreshMe()
                                onDone()
                                dismiss()
                            } catch { self.error = error.userMessage }
                        }
                    }
                }
            }
        }
    }
}

struct CreateTeamView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var sport = "soccer"
    @State private var otherSport = ""
    @State private var season = ""
    @State private var ageGroup = ""
    @State private var level: TeamLevel = .rec
    @State private var gender: TeamGender = .coed
    @State private var listed = false
    @State private var city = ""
    @State private var error: String?

    private var sportValue: String { sport == "other" ? otherSport : sport }

    var body: some View {
        NavigationStack {
            Form {
                TextField(tr("Team name"), text: $name)
                Picker(tr("Sport"), selection: $sport) {
                    ForEach(Sport.all) { s in Label(s.label, systemImage: s.symbol).tag(s.id) }
                    Label(tr("Something else"), systemImage: "sportscourt").tag("other")
                }
                if sport == "other" {
                    TextField(tr("Which sport?"), text: $otherSport)
                }
                TextField(tr("Season, e.g. Fall 2026"), text: $season)
                TextField(tr("Ages, e.g. U12 or 8–10"), text: $ageGroup)
                Section {
                    Picker(tr("Level"), selection: $level) { ForEach(TeamLevel.allCases, id: \.self) { Text($0.label).tag($0) } }
                    Picker(tr("Who plays"), selection: $gender) { ForEach(TeamGender.allCases, id: \.self) { Text($0.label).tag($0) } }
                } footer: {
                    Text(level.hint)
                }
                Section {
                    Toggle(tr("List publicly"), isOn: $listed)
                    if listed { TextField(tr("Town or city"), text: $city) }
                } footer: {
                    Text(tr("Listed teams show up when families look for a team. They see the team's details, never its players. You can change this later."))
                }
                Section(footer: Text(tr("You'll get an invite code for families. Team chat, a parents-only thread and an announcements channel are created for you."))) {}
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("New team"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Create")) {
                        Task {
                            do {
                                let body: JSONBody = [
                                    "name": .string(name), "sport": .string(sportValue), "season": .string(season), "ageGroup": .opt(ageGroup),
                                    "level": .string(level.rawValue), "gender": .string(gender.rawValue), "listed": .bool(listed), "city": .opt(city),
                                    "timezone": .string(TimeZone.current.identifier)
                                ]
                                let _: Team = try await model.api.send("POST", "/teams", body: body)
                                try? await model.refreshMe()
                                dismiss()
                            } catch { self.error = error.userMessage }
                        }
                    }
                    .disabled(name.isEmpty || season.isEmpty || sportValue.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

/// Coaches choose whether and how their team appears in Discover.
struct ListingEditView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let team: Team
    let onSave: (Team) -> Void
    @State private var listed = false
    @State private var recruiting = true
    @State private var level: TeamLevel = .rec
    @State private var gender: TeamGender = .coed
    @State private var city = ""
    @State private var about = ""
    @State private var timezone = "America/Los_Angeles"
    @State private var publicClips = false
    @State private var error: String?
    @State private var busy = false
    /// Where the team plays: imported schedules and notification times are read in this zone.
    private static let zones = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "America/Puerto_Rico", "America/Toronto", "America/Vancouver", "America/Mexico_City", "Europe/London", "Europe/Madrid", "Asia/Shanghai"]

    var body: some View {
        Form {
            Section {
                Toggle(tr("List publicly"), isOn: $listed)
                Toggle(tr("Taking new players"), isOn: $recruiting).disabled(!listed)
            } footer: {
                Text(tr("Families see the team's name, sport, ages, level, town, coaches and the note below. Never the roster."))
            }
            Section {
                Toggle(tr("Let families post game clips publicly"), isOn: $publicClips)
            } footer: {
                Text(tr("Clips show other families’ kids. When this is off, clips are shared with families only. You’re told when one goes public and can take it down."))
            }
            Section(tr("Details")) {
                Picker(tr("Level"), selection: $level) { ForEach(TeamLevel.allCases, id: \.self) { Text($0.label).tag($0) } }
                Picker(tr("Who plays"), selection: $gender) { ForEach(TeamGender.allCases, id: \.self) { Text($0.label).tag($0) } }
                TextField(tr("Town or city"), text: $city)
                Picker(tr("Time zone"), selection: $timezone) {
                    ForEach(Self.zones.contains(timezone) ? Self.zones : [timezone] + Self.zones, id: \.self) { z in
                        Text("\(z.split(separator: "/").last.map { $0.replacingOccurrences(of: "_", with: " ") } ?? z) (\(TimeZone(identifier: z)?.abbreviation() ?? ""))").tag(z)
                    }
                }
            }
            Section {
                TextField(tr("What should families know? Practice days, tryouts, cost…"), text: $about, axis: .vertical)
                    .lineLimit(3...8)
            } header: { Text(tr("About the team")) }
            ErrorBanner(message: error)
        }
        .navigationTitle(tr("Public listing"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button(tr("Save")) { Task { await save() } }.disabled(busy)
            }
        }
        .onAppear {
            listed = team.listed ?? false
            recruiting = team.recruiting ?? true
            level = team.level ?? .rec
            gender = team.gender ?? .coed
            city = team.city ?? ""
            about = team.about ?? ""
            timezone = team.timezone
            publicClips = team.publicClips ?? false
        }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        do {
            let body: JSONBody = [
                "listed": .bool(listed), "recruiting": .bool(recruiting), "level": .string(level.rawValue),
                "gender": .string(gender.rawValue), "city": .opt(city), "about": .opt(about),
                "timezone": .string(timezone), "publicClips": .bool(publicClips)
            ]
            let t: Team = try await model.api.send("PATCH", "/teams/\(team.id)", body: body)
            onSave(t)
            dismiss()
        } catch { self.error = error.userMessage }
    }
}

/// A family's request from Discover, with accept and decline.
struct JoinRequestRow: View {
    let request: JoinRequest
    let decide: (String) async -> Void
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(request.playerName).font(.barlow(.body, .semibold))
                Text("· \(request.age)").font(.barlow(.subheadline)).foregroundStyle(.secondary)
                Spacer()
                Text(request.createdAt, format: .relative(presentation: .named)).font(.barlow(.caption)).foregroundStyle(.secondary)
            }
            if let by = request.requestedBy {
                Text(tr("Asked by {0}", by)).font(.barlow(.caption)).foregroundStyle(.secondary)
            }
            if let m = request.message {
                Text(m).font(.barlow(.callout)).padding(10).frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.paper, in: .rect(cornerRadius: 8))
            }
            HStack {
                Button(tr("Accept")) { act("accept") }.buttonStyle(.borderedProminent)
                Button(tr("Decline")) { act("decline") }.buttonStyle(.bordered)
            }
            .font(.barlow(.subheadline, .bold))
            .disabled(busy)
        }
        .padding(.vertical, 4)
    }

    private func act(_ action: String) {
        busy = true
        Task { await decide(action); busy = false }
    }
}

struct TeamDetailView: View {
    @Environment(AppModel.self) private var model
    let teamId: String
    @State private var removingPlayer: RosterEntry?
    @State private var jerseyFor: RosterEntry?
    @State private var jerseyText = ""
    @State private var team: Team?
    @State private var events: [TeamEvent] = []
    /// Coming up: anything not over yet. Finished games are under Past games.
    private var upcoming: [TeamEvent] { events.filter { $0.endsAt > .now } }
    @State private var error: String?
    @State private var addingEvent = false
    @State private var requests: [JoinRequest] = []
    @State private var divisions: [TeamDivision] = []

    var body: some View {
        List {
            if let t = team {
                Section {
                    TeamBanner(team: t)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Theme.card)
                }
                Section {
                    HStack(spacing: 10) {
                        Button { Task { await openChat(t) } } label: {
                            Label(tr("Team chat"), systemImage: "bubble.left.and.bubble.right.fill").frame(maxWidth: .infinity)
                        }
                        if t.canManage {
                            Button { addingEvent = true } label: {
                                Label(tr("Add event"), systemImage: "plus").frame(maxWidth: .infinity)
                            }
                        }
                    }
                    .buttonStyle(.bordered)
                    .font(.barlow(.subheadline, .bold))
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
                if !requests.isEmpty {
                    Section {
                        ForEach(requests) { r in
                            JoinRequestRow(request: r) { action in await decide(r, action) }
                                .listRowBackground(Theme.card)
                        }
                    } header: {
                        SectionHeading(tr("Asking to join"), count: requests.count)
                    } footer: {
                        Text(tr("From Find a team. Accepting adds the player to the roster and their family gets the schedule and team chat.")).font(.barlow(.footnote))
                    }
                }
                Section {
                    ForEach(upcoming.prefix(10)) { e in
                        NavigationLink(value: EventRoute(id: e.id)) {
                            HStack(spacing: 14) {
                                VStack(spacing: 0) {
                                    Text(e.startsAt.formatted(.dateTime.locale(L10n.locale).month(.abbreviated)).uppercased())
                                        .font(.barlow(.caption2, .bold)).foregroundStyle(Theme.cone)
                                    Text(e.startsAt.formatted(.dateTime.locale(L10n.locale).day())).font(Theme.display(24, relativeTo: .title2))
                                }
                                .frame(width: 40)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(e.displayTitle).font(.barlow(.body, .semibold)).strikethrough(e.isCancelled)
                                        .foregroundStyle(e.isCancelled ? .secondary : .primary)
                                    Text(e.startsAt.formatted(.dateTime.locale(L10n.locale).weekday(.wide).hour().minute()))
                                        .font(.barlow(.subheadline)).foregroundStyle(.secondary)
                                }
                            }
                        }
                        .listRowBackground(Theme.card)
                    }
                    if upcoming.isEmpty {
                        Text(tr("Nothing scheduled yet.")).foregroundStyle(.secondary).listRowBackground(Theme.card)
                    }
                } header: { SectionHeading(tr("Coming up")) }
                PastGamesSection(teamId: t.id)
                if let code = t.familyInviteCode {
                    Section {
                        VStack(alignment: .leading, spacing: 6) {
                            Kicker(tr("Family invite code"), size: 13)
                            Text(code).font(Theme.display(34, relativeTo: .largeTitle)).tracking(2).textSelection(.enabled)
                            ShareLink(item: "\(model.serverURL.absoluteString)/join/\(code)", message: Text(tr("Join {0} on Somos Sports", t.name))) {
                                Label(tr("Share invite link"), systemImage: "square.and.arrow.up").font(.barlow(.subheadline, .bold))
                            }
                            .padding(.top, 4)
                        }
                        .padding(.vertical, 4)
                        .listRowBackground(Theme.card)
                        if let staff = t.staffInviteCode {
                            LabeledContent {
                                Text(staff).font(.barlow(.body, .bold)).monospaced().textSelection(.enabled)
                            } label: {
                                Text(t.staffInviteRole == "manager" ? tr("Manager code") : tr("Coach code")).font(.barlow(.body))
                            }
                            .listRowBackground(Theme.card)
                            Button(t.staffInviteRole == "manager" ? tr("Make it a coach code") : tr("Make it a manager code")) {
                                Task {
                                    do { team = try await model.api.send("POST", "/teams/\(t.id)/invites", body: ["kind": "staff", "role": t.staffInviteRole == "manager" ? "coach" : "manager"]) } catch { self.error = error.userMessage }
                                }
                            }
                            .font(.barlow(.subheadline))
                            .listRowBackground(Theme.card)
                        }
                        if let fam = t.families {
                            NavigationLink { FamiliesView(teamId: t.id).paper() } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(tr("Imported families")).font(.barlow(.body, .semibold))
                                    Text(tr("{0} of {1} linked to an account", fam.linked, fam.total)).font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                            .listRowBackground(Theme.card)
                        }
                    } header: {
                        SectionHeading(tr("Invite families"))
                    } footer: {
                        Text(tr("Parents enter the family code on the Me tab, then pick which of their kids are on the team.")).font(.barlow(.footnote))
                    }
                }
                if !divisions.isEmpty {
                    Section {
                        ForEach(divisions) { d in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(d.leagueName) · \(d.divisionName)").font(.barlow(.body, .semibold))
                                    Text(d.orgName).font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                                Spacer()
                                switch d.status {
                                case "accepted": Kicker(tr("In"), color: Theme.going, size: 11)
                                case "pending": Kicker(tr("Waiting"), color: Theme.maybe, size: 11)
                                case "declined": Kicker(tr("Declined"), color: .secondary, size: 11)
                                default:
                                    Button(tr("Enter")) {
                                        Task {
                                            do {
                                                let _: Division = try await model.api.send("POST", "/divisions/\(d.divisionId)/teams", body: ["teamId": t.id])
                                                await load()
                                            } catch { self.error = error.userMessage }
                                        }
                                    }
                                    .buttonStyle(.bordered).font(.barlow(.caption, .bold))
                                }
                            }
                            .listRowBackground(Theme.card)
                        }
                    } header: { SectionHeading(tr("Leagues")) }
                }
                TeamExtrasSections(teamId: t.id, staff: t.canManage)
                if t.canManage { PayoutsSection(kind: "team", id: t.id) }
                TeamTripsSection(teamId: t.id, staff: t.canManage, events: events, mine: t.myPlayerIds)
                if t.familyInviteCode != nil { RosterToolsSection(teamId: t.id) }
                if t.familyInviteCode != nil {
                    Section {
                        NavigationLink {
                            ListingEditView(team: t) { team = $0 }.paper()
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: t.listed == true ? "megaphone.fill" : "eye.slash")
                                    .foregroundStyle(t.listed == true ? Theme.pitch : .secondary)
                                    .frame(width: 34, height: 34)
                                    .background((t.listed == true ? Theme.pitch : Color.secondary).opacity(0.12), in: .rect(cornerRadius: 8))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(t.listed == true ? tr("Listed publicly") : tr("Not listed publicly")).font(.barlow(.body, .semibold))
                                    Text(t.listed == true ? (t.recruiting == false ? tr("Shown as full: no new requests") : tr("Families can ask to join")) : tr("Only people with your invite code can find this team"))
                                        .font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                        }
                        .listRowBackground(Theme.card)
                    } header: { SectionHeading(tr("Finding players")) }
                }
                Section {
                    ForEach(t.roster) { r in
                        HStack(spacing: 12) {
                            Text(r.jersey ?? "–").font(Theme.display(20, relativeTo: .title3)).monospacedDigit()
                                .frame(width: 34, height: 34)
                                .background(Color(hex: t.color).opacity(0.15), in: .rect(cornerRadius: 6))
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 6) {
                                    Text("\(r.firstName) \(r.lastName)").font(.barlow(.body, .semibold))
                                    if t.myPlayerIds.contains(r.playerId) { Kicker(tr("Yours"), color: Theme.pitch, size: 12) }
                                }
                                if !r.guardians.isEmpty {
                                    Text(tr("Parents: ") + r.guardians.map(\.name).joined(separator: ", "))
                                        .font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                        }
                        .listRowBackground(Theme.card)
                        .swipeActions {
                            // Coaches take a player off; a family can take their own kid off the team.
                            if t.familyInviteCode != nil || t.myPlayerIds.contains(r.playerId) {
                                Button(t.familyInviteCode != nil ? tr("Remove") : tr("Leave team"), role: .destructive) { removingPlayer = r }
                            }
                            if t.familyInviteCode != nil { Button(tr("Jersey")) { jerseyFor = r; jerseyText = r.jersey ?? "" }.tint(Theme.pitch) }
                        }
                    }
                } header: { SectionHeading(tr("Roster"), count: t.roster.count) }
                Section {
                    ForEach(t.staff) { s in
                        LabeledContent {
                            Text(tr(s.role.capitalized)).font(.barlow(.subheadline))
                        } label: {
                            Text(s.name).font(.barlow(.body, .semibold))
                        }
                        .listRowBackground(Theme.card)
                        .swipeActions {
                            if t.familyInviteCode != nil && t.staff.count > 1 {
                                Button(s.userId == model.user?.id ? tr("Leave") : tr("Remove"), role: .destructive) { removeStaff(s) }
                            }
                        }
                    }
                } header: { SectionHeading(tr("Coaches and staff")) } footer: {
                    if t.familyInviteCode != nil && t.staff.count > 1 { Text(tr("Swipe someone to take them off the staff.")).font(.barlow(.footnote)) }
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(20)
        .navigationTitle(team?.name ?? tr("Team"))
        .reportMenu(team.flatMap { $0.canManage ? nil : ReportTarget(kind: "team", targetId: $0.id, name: $0.name) })
        .confirmationDialog(tr("Take {0} off this team?", removingPlayer?.firstName ?? ""), isPresented: Binding(get: { removingPlayer != nil }, set: { if !$0 { removingPlayer = nil } }), titleVisibility: .visible) {
            Button(tr("Remove"), role: .destructive) {
                if let r = removingPlayer {
                    Task {
                        do { try await model.api.send("DELETE", "/teams/\(teamId)/roster/\(r.playerId)"); await load(); try? await model.refreshMe() } catch { self.error = error.userMessage }
                    }
                }
            }
        }
        .alert(tr("Jersey number"), isPresented: Binding(get: { jerseyFor != nil }, set: { if !$0 { jerseyFor = nil } })) {
            TextField("#", text: $jerseyText).keyboardType(.numbersAndPunctuation)
            Button(tr("Save")) {
                if let r = jerseyFor {
                    Task {
                        do { team = try await model.api.send("PATCH", "/teams/\(teamId)/roster/\(r.playerId)", body: ["jersey": jerseyText.trimmingCharacters(in: .whitespaces)]) } catch { self.error = error.userMessage }
                    }
                }
            }
            Button(tr("Cancel"), role: .cancel) {}
        }
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $addingEvent, onDismiss: { Task { await load() } }) {
            if let t = team { EventFormView(teams: model.teams.filter { $0.id == t.id }, existing: nil) }
        }
    }

    private func removeStaff(_ s: StaffEntry) {
        Task {
            do {
                try await model.api.send("DELETE", "/teams/\(teamId)/staff/\(s.userId)")
                if s.userId == model.user?.id { try? await model.refreshMe() } else { await load() }
            } catch { self.error = error.userMessage }
        }
    }

    private func load() async {
        do {
            async let t: Team = model.api.get("/teams/\(teamId)")
            async let e: [TeamEvent] = model.api.get("/events?scope=team&scopeId=\(teamId)")
            team = try await t
            events = try await e
            divisions = team?.access == "staff" ? ((try? await model.api.get("/teams/\(teamId)/divisions")) ?? []) : []
            if (team?.pendingRequests ?? 0) > 0 {
                requests = (try? await model.api.get("/teams/\(teamId)/requests")) ?? []
            } else {
                requests = []
            }
        } catch { self.error = error.userMessage }
    }

    private func decide(_ r: JoinRequest, _ action: String) async {
        do {
            requests = try await model.api.send("POST", "/teams/\(teamId)/requests/\(r.id)", body: ["action": action])
            if action == "accept" { team = try await model.api.get("/teams/\(teamId)") }
        } catch { self.error = error.userMessage }
    }

    /// Jump to this team's chat room on the Chat tab.
    private func openChat(_ t: Team) async {
        do {
            let channels: [Channel] = try await model.api.get("/channels")
            guard let c = channels.first(where: { $0.teamId == t.id && $0.kind == .team }) else { return }
            model.pendingChannelId = c.id
            model.selectedTab = .chat
        } catch { self.error = error.userMessage }
    }
}

/// Kit-stripe header: the team colour across the top, then name, details and your role.
private struct TeamBanner: View {
    let team: Team
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Rectangle().fill(Color(hex: team.color)).frame(height: 8)
            Rectangle().fill(Color(hex: team.color).opacity(0.35)).frame(height: 3)
            VStack(alignment: .leading, spacing: 6) {
                Kicker([Sport.of(team.sport).label, team.level?.label, team.ageGroup].compactMap { $0 }.joined(separator: " · "), color: Theme.cone, size: 13)
                Text(team.name).font(Theme.display(30, relativeTo: .title))
                Text([team.season, team.clubName].compactMap { $0 }.joined(separator: " · "))
                    .font(.barlow(.subheadline)).foregroundStyle(.secondary)
                Text(tr("{0} · {1} on the roster", team.roleLabel, team.roster.count))
                    .font(.barlow(.caption, .semibold)).foregroundStyle(Theme.pitch)
                    .padding(.top, 2)
            }
            .padding(16)
        }
    }
}
