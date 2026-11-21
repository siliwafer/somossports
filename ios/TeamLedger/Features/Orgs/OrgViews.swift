import SwiftUI

/// Organizations you run or your teams play in, and leagues taking teams.
struct OrgsView: View {
    @Environment(AppModel.self) private var model
    @State private var orgs: [OrgSummary] = []
    @State private var open: [League] = []
    @State private var creating = false
    @State private var error: String?

    var body: some View {
        List {
            Section {
                ForEach(orgs) { o in
                    NavigationLink { OrgDetailView(orgId: o.id).paper() } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(o.name).font(.barlow(.body, .semibold))
                            Text([o.city, "\(o.leagueCount) league\(o.leagueCount == 1 ? "" : "s")", o.roles.isEmpty ? "Your team plays here" : o.roles.joined(separator: ", ")].compactMap { $0 }.joined(separator: " · "))
                                .font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                    .listRowBackground(Theme.card)
                }
                if orgs.isEmpty { Text("You don't run an organization, and none of your teams are in a league yet.").font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card) }
                ActionRow(title: "New organization", symbol: "plus") { creating = true }
            } header: {
                SectionHeading("Yours")
            } footer: {
                Text("Rec centers, leagues and schools run seasons here: divisions by age and gender, team registration, brackets or round robins, and refs.").font(.barlow(.footnote))
            }
            if !open.isEmpty {
                Section {
                    ForEach(open) { l in
                        NavigationLink { OrgDetailView(orgId: l.orgId).paper() } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Kicker("\(Sport.of(l.sport).label) · \(l.season) · \(l.orgName)", color: Theme.cone, size: 11)
                                Text(l.name).font(.barlow(.body, .semibold))
                                Text(l.divisions.map(\.name).joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                        }
                        .listRowBackground(Theme.card)
                    }
                } header: { SectionHeading("Leagues taking teams") }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .paper()
        .navigationTitle("Leagues")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .alert("New organization", isPresented: $creating) {
            OrgCreateFields { await load() }
        }
    }

    private func load() async {
        do {
            async let a: [OrgSummary] = model.api.get("/orgs")
            async let b: [League] = model.api.get("/leagues")
            (orgs, open) = try await (a, b)
        } catch { self.error = error.localizedDescription }
    }
}

private struct OrgCreateFields: View {
    @Environment(AppModel.self) private var model
    let onDone: () async -> Void
    @State private var name = ""
    @State private var city = ""
    var body: some View {
        TextField("Name, e.g. San Mateo Parks & Rec", text: $name)
        TextField("Town or city", text: $city)
        Button("Cancel", role: .cancel) {}
        Button("Create") {
            Task {
                let _: OrgDetail? = try? await model.api.send("POST", "/orgs", body: ["name": .string(name), "city": .opt(city), "kind": .string("rec_center")] as JSONBody)
                await onDone()
            }
        }
    }
}

/// One organization: its leagues, divisions, registrations, brackets, scores and refs.
struct OrgDetailView: View {
    @Environment(AppModel.self) private var model
    let orgId: String
    @State private var org: OrgDetail?
    @State private var myTeams: [TeamSummary] = []
    @State private var refs: [RefProfile] = []
    @State private var newLeague = false
    @State private var newDivisionFor: League?
    @State private var scheduling: Division?
    @State private var scoring: LeagueMatch?
    @State private var refFor: (LeagueMatch, String)?
    @State private var error: String?
    @State private var rulesFor: Division?
    @State private var agentsFor: Division?

    private func ageWindow(_ d: Division) -> String {
        switch (d.bornAfter, d.bornBefore) {
        case (nil, nil): "Any age"
        case let (a?, nil): "Born on or after \(a)"
        case let (nil, b?): "Born on or before \(b)"
        case let (a?, b?): "Born \(a) to \(b)"
        }
    }

    private let genders = ["coed": "Coed", "girls": "Girls", "boys": "Boys", "women": "Women", "men": "Men", "open": "Open"]

    var body: some View {
        List {
            if let o = org {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(o.name).font(Theme.display(26, relativeTo: .title2))
                        Text([o.city, o.about].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                    if o.canManage { ActionRow(title: "New league", symbol: "plus") { newLeague = true } }
                }
                .listRowBackground(Theme.card)

                if o.isAdmin == true {
                    Section {
                        if o.public == true, let slug = o.slug {
                            Link(destination: model.webURL("l/\(slug)")) { Label("/l/\(slug)", systemImage: "globe") }
                            ShareLink(item: model.webURL("l/\(slug)")) { Label("Share the link", systemImage: "square.and.arrow.up") }
                            Button("Unpublish", role: .destructive) { act { try await model.api.send("PUT", "/orgs/\(o.id)/public", body: ["public": JSONValue.bool(false)]) } }
                        } else {
                            Button("Publish", systemImage: "globe") { act { try await model.api.send("PUT", "/orgs/\(o.id)/public", body: ["public": JSONValue.bool(true)]) } }
                        }
                    } header: { SectionHeading("Public league page") } footer: {
                        Text("Schedules, brackets and standings for your website. Team names only: no players or addresses.").font(.barlow(.footnote))
                    }
                    .listRowBackground(Theme.card)
                }

                ForEach(o.leagues) { l in
                    Section {
                        HStack {
                            Kicker(l.registrationOpen ? "Taking teams" : "Registration closed", color: l.registrationOpen ? Theme.going : .secondary, size: 11)
                            Spacer()
                            if l.canManage {
                                Button(l.registrationOpen ? "Close" : "Open") { act { try await model.api.send("PATCH", "/leagues/\(l.id)", body: ["registrationOpen": JSONValue.bool(!l.registrationOpen)]) } }
                                Button("+ Division") { newDivisionFor = l }
                                if org?.isAdmin == true { Button("+ Waiver") { act { try await model.api.send("POST", "/leagues/\(l.id)/forms", body: ["kind": "waiver", "title": "\(l.name) waiver"]) } } }
                            }
                        }
                        .buttonStyle(.borderless).font(.barlow(.caption, .bold))
                        ForEach(l.divisions) { d in divisionView(l, d) }
                        if l.divisions.isEmpty { Text("No divisions yet.").font(.barlow(.callout)).foregroundStyle(.secondary) }
                    } header: {
                        SectionHeading("\(l.name) · \(l.season)")
                    }
                    .listRowBackground(Theme.card)
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(16)
        .navigationTitle(org?.name ?? "Organization")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $newLeague, onDismiss: { Task { await load() } }) { NewLeagueForm(orgId: orgId) }
        .sheet(item: $newDivisionFor, onDismiss: { Task { await load() } }) { NewDivisionForm(leagueId: $0.id) }
        .sheet(item: $scheduling, onDismiss: { Task { await load() } }) { ScheduleDivisionForm(division: $0) }
        .sheet(item: $scoring, onDismiss: { Task { await load() } }) { ScoreForm(match: $0) }
        .sheet(item: $rulesFor, onDismiss: { Task { await load() } }) { DivisionRulesForm(division: $0, admin: org?.isAdmin == true) }
        .sheet(item: $agentsFor, onDismiss: { Task { await load() } }) { FreeAgentsSheet(division: $0) }
        .sheet(isPresented: Binding(get: { refFor != nil }, set: { if !$0 { refFor = nil } }), onDismiss: { Task { await load() } }) {
            if let (m, sport) = refFor { AssignRefForm(match: m, refs: refs.filter { $0.sports.contains(sport) && !m.refs.map(\.userId).contains($0.userId) }) }
        }
    }

    @ViewBuilder private func divisionView(_ l: League, _ d: Division) -> some View {
        let accepted = d.teams.filter { $0.status == "accepted" }
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(d.name).font(Theme.display(20, relativeTo: .title3))
                Text("\(genders[d.gender] ?? d.gender)\(d.ageGroup.map { " · \($0)" } ?? "") · \(d.format == "single_elim" ? "Bracket" : "Round robin") · \(accepted.count)\(d.maxTeams.map { "/\($0)" } ?? "")")
                    .font(.barlow(.caption)).foregroundStyle(.secondary)
            }
            HStack {
                Text("\(d.feeCents.map { "\(money($0)) a team" } ?? "No fee") · \(ageWindow(d))").font(.barlow(.caption)).foregroundStyle(.secondary)
                Spacer()
                if l.canManage { Button("Fee and ages") { rulesFor = d }.font(.barlow(.caption, .bold)).buttonStyle(.borderless) }
            }
            if l.canManage, let n = d.freeAgents, n > 0 {
                Button("\(n) player\(n == 1 ? "" : "s") looking for a team", systemImage: "person.badge.plus") { agentsFor = d }
                    .font(.barlow(.caption, .bold)).buttonStyle(.bordered)
            }
            if let table = d.standings, table.contains(where: { $0.played > 0 }) {
                ForEach(Array(table.enumerated()), id: \.element.id) { i, r in
                    HStack {
                        Text("\(i + 1). \(r.teamName)").font(.barlow(.caption, .semibold))
                        Spacer()
                        Text("\(r.w)-\(r.l)-\(r.t) · \(r.diff >= 0 ? "+" : "")\(r.diff) · \(r.pts) pts").font(.barlow(.caption).monospacedDigit())
                    }
                }
            }
            ForEach(d.teams) { t in
                HStack {
                    KidDot(hex: t.color)
                    Text("\(t.seed.map { "\($0). " } ?? "")\(t.name)").font(.barlow(.subheadline, .semibold))
                    if d.scheduled { Text("\(t.wins)–\(t.losses)\(t.ties > 0 ? "–\(t.ties)" : "")").font(.barlow(.caption)).foregroundStyle(.secondary) }
                    Spacer()
                    if t.status == "pending" {
                        if l.canManage {
                            Button("Accept") { act { try await model.api.send("POST", "/divisions/\(d.id)/teams/\(t.teamId)", body: ["action": "accept"]) } }.buttonStyle(.borderedProminent)
                            Button("Decline") { act { try await model.api.send("POST", "/divisions/\(d.id)/teams/\(t.teamId)", body: ["action": "decline"]) } }.buttonStyle(.bordered)
                        } else { Kicker("Waiting", color: Theme.maybe, size: 11) }
                    } else if t.status == "declined" { Kicker("Declined", color: .secondary, size: 11) }
                    if let f = t.fee { Kicker(f == "paid" ? "Paid" : f == "due" ? "Fee due" : "Waived", color: f == "due" ? Theme.cone : Theme.going, size: 10) }
                    if (t.ineligible ?? 0) > 0 { Kicker("\(t.ineligible!) over age", color: Theme.out, size: 10) }
                }
                .font(.barlow(.caption, .bold))
            }
            if l.registrationOpen && !d.scheduled {
                let mine = myTeams.filter { $0.sport == l.sport && $0.access == "staff" && !d.teams.map(\.teamId).contains($0.id) }
                ForEach(mine) { t in
                    Button("Enter \(t.name)", systemImage: "plus.circle") { act { try await model.api.send("POST", "/divisions/\(d.id)/teams", body: ["teamId": t.id]) } }
                        .font(.barlow(.caption, .bold)).buttonStyle(.borderless)
                }
            }
            if l.canManage && !d.scheduled && accepted.count >= 2 {
                Button(d.format == "single_elim" ? "Make the bracket" : "Make the schedule", systemImage: "calendar.badge.plus") { scheduling = d }
                    .buttonStyle(.borderedProminent).font(.barlow(.subheadline, .bold))
            }
            if d.scheduled {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .center, spacing: 12) {
                        ForEach(Array(Set(d.matches.map(\.round))).sorted(), id: \.self) { round in
                            VStack(spacing: 10) {
                                let ms = d.matches.filter { $0.round == round }
                                Kicker(ms.first?.roundName ?? "", color: Theme.cone, size: 11)
                                ForEach(ms) { m in matchCard(l, m) }
                            }
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
        .padding(.vertical, 6)
    }

    private func matchCard(_ l: League, _ m: LeagueMatch) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach([m.home, m.away], id: \.self) { side in
                HStack(spacing: 6) {
                    if let c = side.color { KidDot(hex: c, size: 8) }
                    Text(m.label(side)).font(.barlow(.caption, m.winnerTeamId != nil && m.winnerTeamId == side.teamId ? .bold : .regular)).lineLimit(1)
                    Spacer()
                    Text(side.score.map(String.init) ?? "").font(.barlow(.caption, .bold))
                }
            }
            if let s = m.startsAt, m.bothKnown { Text(s.formatted(.dateTime.month().day().hour().minute())).font(.barlow(.caption2)).foregroundStyle(.secondary) }
            if !m.refs.isEmpty { Label(m.refs.map { $0.name + ($0.status == "requested" ? " (asked)" : "") }.joined(separator: ", "), systemImage: "figure.run").font(.barlow(.caption2)) }
            if m.bothKnown && (l.canManage || org?.roles.contains("ref_coordinator") == true) {
                HStack {
                    if l.canManage { Button("Score") { scoring = m } }
                    Button("Refs") { refFor = (m, l.sport) }
                }
                .buttonStyle(.borderless).font(.barlow(.caption, .bold))
            }
        }
        .padding(8)
        .frame(width: 190)
        .background(Theme.paper, in: .rect(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(m.status == "final" ? Theme.rule.opacity(0.5) : Theme.line))
    }

    private func load() async {
        do {
            let o: OrgDetail = try await model.api.get("/orgs/\(orgId)")
            org = o
            myTeams = model.teams
            if o.canManage || o.roles.contains("ref_coordinator") { refs = (try? await model.api.get("/refs")) ?? [] }
            error = nil
        } catch { self.error = error.localizedDescription }
    }
    private func act(_ op: @escaping () async throws -> Void) {
        Task { do { try await op(); await load(); try? await model.refreshMe() } catch { self.error = error.localizedDescription } }
    }
}

private struct FormShell<Content: View>: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let action: String
    let save: () async throws -> Void
    @ViewBuilder let content: Content
    @State private var error: String?
    var body: some View {
        NavigationStack {
            Form { content; ErrorBanner(message: error) }
                .paper()
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(action) { Task { do { try await save(); dismiss() } catch { self.error = error.localizedDescription } } }
                    }
                }
        }
    }
}

private struct NewLeagueForm: View {
    @Environment(AppModel.self) private var model
    let orgId: String
    @State private var name = ""
    @State private var sport = "soccer"
    @State private var season = ""
    var body: some View {
        FormShell(title: "New league", action: "Create", save: {
            try await model.api.send("POST", "/orgs/\(orgId)/leagues", body: ["name": .string(name), "sport": .string(sport), "season": .string(season)] as JSONBody)
        }) {
            TextField("League name, e.g. Spring Rec Soccer", text: $name)
            Picker("Sport", selection: $sport) { ForEach(Sport.all) { Label($0.label, systemImage: $0.symbol).tag($0.id) } }
            TextField("Season, e.g. Spring 2027", text: $season)
        }
    }
}

private struct NewDivisionForm: View {
    @Environment(AppModel.self) private var model
    let leagueId: String
    @State private var name = ""
    @State private var ageGroup = ""
    @State private var gender = "coed"
    @State private var format = "single_elim"
    @State private var maxTeams = 8
    var body: some View {
        FormShell(title: "New division", action: "Add", save: {
            try await model.api.send("POST", "/leagues/\(leagueId)/divisions", body: ["name": .string(name), "ageGroup": .opt(ageGroup), "gender": .string(gender), "format": .string(format), "maxTeams": .int(maxTeams)] as JSONBody)
        }) {
            TextField("Division name, e.g. U10 Coed", text: $name)
            TextField("Ages, e.g. U10", text: $ageGroup)
            Picker("Who plays", selection: $gender) { ForEach(["coed", "girls", "boys", "women", "men", "open"], id: \.self) { Text($0.capitalized).tag($0) } }
            Picker("Format", selection: $format) { Text("Bracket").tag("single_elim"); Text("Round robin").tag("round_robin") }.pickerStyle(.segmented)
            Stepper("Up to \(maxTeams) teams", value: $maxTeams, in: 2...64)
        }
    }
}

private struct ScheduleDivisionForm: View {
    @Environment(AppModel.self) private var model
    let division: Division
    @State private var first = Calendar.current.date(byAdding: .day, value: 7, to: .now)!
    @State private var minutes = 60
    @State private var days = 7
    @State private var venue = ""
    @State private var address = ""
    var body: some View {
        FormShell(title: division.format == "single_elim" ? "Make the bracket" : "Make the schedule", action: "Make it", save: {
            try await model.api.send("POST", "/divisions/\(division.id)/schedule", body: [
                "firstGameAt": .date(first), "gameMinutes": .int(minutes), "daysBetweenRounds": .int(days), "locationName": .opt(venue), "address": .opt(address)
            ] as JSONBody)
        }) {
            DatePicker("First game", selection: $first)
            Stepper("Games last \(minutes) min", value: $minutes, in: 15...300, step: 15)
            Stepper("\(days) days between rounds", value: $days, in: 0...30)
            TextField("Venue", text: $venue)
            TextField("Address", text: $address)
            Section(footer: Text(division.format == "single_elim" ? "Top seeds get byes when the count isn't a power of two. Winners move on automatically, and each game goes on both teams' schedules." : "Everyone plays everyone once. Each game goes on both teams' schedules.")) {}
        }
    }
}

private struct ScoreForm: View {
    @Environment(AppModel.self) private var model
    let match: LeagueMatch
    @State private var home = 0
    @State private var away = 0
    var body: some View {
        FormShell(title: "Final score", action: "Save", save: {
            try await model.api.send("POST", "/matches/\(match.id)/score", body: ["homeScore": .int(home), "awayScore": .int(away)] as JSONBody)
        }) {
            Stepper("\(match.label(match.home)): \(home)", value: $home, in: 0...300)
            Stepper("\(match.label(match.away)): \(away)", value: $away, in: 0...300)
        }
        .onAppear { home = match.home.score ?? 0; away = match.away.score ?? 0 }
    }
}

private struct AssignRefForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let match: LeagueMatch
    let refs: [RefProfile]
    @State private var error: String?
    var body: some View {
        NavigationStack {
            List {
                ForEach(refs) { r in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(r.name).font(.barlow(.body, .semibold))
                            Text(r.city ?? "").font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("Assign") { place(r, "assign") }.buttonStyle(.borderedProminent)
                        Button("Ask") { place(r, "request") }.buttonStyle(.bordered)
                    }
                    .font(.barlow(.caption, .bold))
                }
                if refs.isEmpty { Text("No other refs for this sport.").foregroundStyle(.secondary) }
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle("Refs: \(match.label(match.home)) vs. \(match.label(match.away))")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
    }
    private func place(_ r: RefProfile, _ mode: String) {
        Task {
            do {
                try await model.api.send("POST", "/refs/assignments", body: ["matchId": .string(match.id), "refUserId": .string(r.userId), "mode": .string(mode)] as JSONBody)
                dismiss()
            } catch { self.error = error.localizedDescription }
        }
    }
}


/// Organizer: the division's registration fee and birthdate window.
private struct DivisionRulesForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let division: Division
    let admin: Bool
    @State private var fee = ""
    @State private var after = ""
    @State private var before = ""
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                if admin {
                    Section { TextField("Fee per team ($), blank for free", text: $fee).keyboardType(.decimalPad) } footer: {
                        Text("Teams owe it when you accept them; coaches pay from the app.")
                    }
                }
                Section {
                    TextField("Born on or after (YYYY-MM-DD)", text: $after).keyboardType(.numbersAndPunctuation)
                    TextField("Born on or before (YYYY-MM-DD)", text: $before).keyboardType(.numbersAndPunctuation)
                } footer: { Text("Teams with players outside this window can't enter.") }
                ErrorBanner(message: error)
            }
            .navigationTitle(division.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save") { save() } }
            }
            .onAppear {
                fee = division.feeCents.map { String(format: $0 % 100 == 0 ? "%.0f" : "%.2f", Double($0) / 100) } ?? ""
                after = division.bornAfter ?? ""
                before = division.bornBefore ?? ""
            }
        }
    }

    private func save() {
        Task {
            do {
                if admin {
                    let cents = Double(fee).map { JSONValue.int(Int(($0 * 100).rounded())) } ?? .null
                    try await model.api.send("PUT", "/divisions/\(division.id)/fee", body: ["feeCents": cents] as JSONBody)
                }
                try await model.api.send("PUT", "/divisions/\(division.id)/eligibility", body: ["bornAfter": JSONValue.opt(after), "bornBefore": .opt(before)] as JSONBody)
                dismiss()
            } catch { self.error = error.localizedDescription }
        }
    }
}

/// Organizer: players who signed up on their own; place each on a team.
private struct FreeAgentsSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let division: Division
    @State private var agents: [FreeAgent] = []
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                ForEach(agents) { f in
                    VStack(alignment: .leading, spacing: 6) {
                        Text("\(f.playerName) · \(f.age)").font(.barlow(.body, .semibold))
                        Text([f.positions ?? "Any position", f.note].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                        if f.status == "placed" {
                            Kicker("On \(f.teamName ?? "a team")", color: Theme.going, size: 11)
                        } else {
                            Menu("Place on a team") {
                                ForEach(division.teams.filter { $0.status == "accepted" }) { t in
                                    Button(t.name) { place(f, t.teamId) }
                                }
                            }
                            .font(.barlow(.subheadline, .bold))
                        }
                    }
                    .listRowBackground(Theme.card)
                }
                ErrorBanner(message: error).listRowBackground(Color.clear)
            }
            .paper()
            .navigationTitle("Looking for a team")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task { agents = (try? await model.api.get("/divisions/\(division.id)/free-agents")) ?? [] }
        }
    }

    private func place(_ f: FreeAgent, _ teamId: String) {
        Task {
            do { agents = try await model.api.send("POST", "/free-agents/\(f.id)", body: ["teamId": teamId]) } catch { self.error = error.localizedDescription }
        }
    }
}
