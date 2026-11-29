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
                            Text([o.city, trn(o.leagueCount, "1 league", "{0} leagues"), o.roles.isEmpty ? tr("Your team plays here") : o.roles.map(trv).joined(separator: ", ")].compactMap { $0 }.joined(separator: " · "))
                                .font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                    .listRowBackground(Theme.card)
                }
                if orgs.isEmpty { Text(tr("You don't run an organization, and none of your teams are in a league yet.")).font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card) }
                ActionRow(title: tr("New organization"), symbol: "plus") { creating = true }
            } header: {
                SectionHeading(tr("Yours"))
            } footer: {
                Text(tr("Rec centers, leagues and schools run seasons here: divisions by age and gender, team registration, brackets or round robins, and refs.")).font(.barlow(.footnote))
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
                } header: { SectionHeading(tr("Leagues taking teams")) }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .paper()
        .navigationTitle(tr("Leagues"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .alert(tr("New organization"), isPresented: $creating) {
            OrgCreateFields { await load() }
        }
    }

    private func load() async {
        do {
            async let a: [OrgSummary] = model.api.get("/orgs")
            async let b: [League] = model.api.get("/leagues")
            (orgs, open) = try await (a, b)
        } catch { self.error = error.userMessage }
    }
}

private struct OrgCreateFields: View {
    @Environment(AppModel.self) private var model
    let onDone: () async -> Void
    @State private var name = ""
    @State private var city = ""
    var body: some View {
        TextField(tr("Name, e.g. San Mateo Parks & Rec"), text: $name)
        TextField(tr("Town or city"), text: $city)
        Button(tr("Cancel"), role: .cancel) {}
        Button(tr("Create")) {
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
    @State private var newForm: NewFormTarget?
    @State private var scheduling: Division?
    @State private var scoring: LeagueMatch?
    @State private var moving: LeagueMatch?
    @State private var refFor: (LeagueMatch, String)?
    @State private var addingStaff = false
    @State private var error: String?
    @State private var rulesFor: Division?
    @State private var agentsFor: Division?

    private func ageWindow(_ d: Division) -> String {
        switch (d.bornAfter, d.bornBefore) {
        case (nil, nil): tr("Any age")
        case let (a?, nil): tr("Born on or after {0}", a)
        case let (nil, b?): tr("Born on or before {0}", b)
        case let (a?, b?): tr("Born {0} to {1}", a, b)
        }
    }

    private let genders = ["coed": tr("Coed"), "girls": tr("Girls"), "boys": tr("Boys"), "women": tr("Women"), "men": tr("Men"), "open": tr("Open")]

    var body: some View {
        List {
            if let o = org {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(o.name).font(Theme.display(26, relativeTo: .title2))
                        Text([o.city, o.about].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                    if o.canManage { ActionRow(title: tr("New league"), symbol: "plus") { newLeague = true } }
                }
                .listRowBackground(Theme.card)

                if o.canManage {
                    Section {
                        ForEach(o.staff, id: \.self) { s in
                            LabeledContent(s.name) { Text(trv(s.role)).font(.barlow(.caption)) }
                                .swipeActions { if o.isAdmin == true { Button(tr("Remove"), role: .destructive) { act { try await model.api.send("DELETE", "/orgs/\(o.id)/staff?userId=\(s.userId)&role=\(s.role)") } } } }
                        }
                        if o.isAdmin == true { ActionRow(title: tr("Add staff"), symbol: "person.badge.plus") { addingStaff = true } }
                    } header: { SectionHeading(tr("Staff")) } footer: {
                        if o.isAdmin == true { Text(tr("Swipe to remove someone. An organization always keeps at least one admin.")).font(.barlow(.footnote)) }
                    }
                    .listRowBackground(Theme.card)
                }

                if o.isAdmin == true {
                    Section {
                        if o.public == true, let slug = o.slug {
                            Link(destination: model.webURL("l/\(slug)")) { Label("/l/\(slug)", systemImage: "globe") }
                            ShareLink(item: model.webURL("l/\(slug)")) { Label(tr("Share the link"), systemImage: "square.and.arrow.up") }
                            Button(tr("Unpublish"), role: .destructive) { act { try await model.api.send("PUT", "/orgs/\(o.id)/public", body: ["public": JSONValue.bool(false)]) } }
                        } else {
                            Button(tr("Publish"), systemImage: "globe") { act { try await model.api.send("PUT", "/orgs/\(o.id)/public", body: ["public": JSONValue.bool(true)]) } }
                        }
                    } header: { SectionHeading(tr("Public league page")) } footer: {
                        Text(tr("Schedules, brackets and standings for your website. Team names only: no players or addresses.")).font(.barlow(.footnote))
                    }
                    .listRowBackground(Theme.card)
                }

                if let fee = o.playerFee, o.isAdmin == true || fee.isActive {
                    OrgPlayerFeeSection(orgId: o.id, fee: fee, admin: o.isAdmin == true) { await load() }
                }
                if o.isAdmin == true { PayoutsSection(kind: "org", id: o.id) }

                if !(o.venues ?? []).isEmpty || o.canTicket == true {
                    OrgVenuesSection(org: o) { await load() }
                }
                OrgTicketSalesSection(org: o)

                ForEach(o.leagues) { l in
                    Section {
                        HStack {
                            Kicker(l.registrationOpen ? tr("Taking teams") : tr("Registration closed"), color: l.registrationOpen ? Theme.going : .secondary, size: 11)
                            Spacer()
                            if l.canManage {
                                Button(l.registrationOpen ? tr("Close") : tr("Open")) { act { try await model.api.send("PATCH", "/leagues/\(l.id)", body: ["registrationOpen": JSONValue.bool(!l.registrationOpen)]) } }
                                Button(tr("+ Division")) { newDivisionFor = l }
                                if org?.isAdmin == true && !(l.forms ?? []).contains(where: { $0.kind == "waiver" }) { Button(tr("+ League waiver")) { newForm = NewFormTarget(teamId: nil, leagueId: l.id, kind: "waiver") } }
                                if org?.isAdmin == true { Button(tr("+ League form")) { newForm = NewFormTarget(teamId: nil, leagueId: l.id, kind: "custom") } }
                            }
                        }
                        .buttonStyle(.borderless).font(.barlow(.caption, .bold))
                        // Who's signed each league form; tap for the list, reminders or to delete it.
                        ForEach(l.forms ?? []) { f in
                            NavigationLink { FormFillView(formId: f.id, playerId: nil).paper() } label: {
                                LabeledContent(f.title) { Text(tr("{0} of {1} signed", f.done, f.total)).font(.barlow(.caption)) }
                            }
                        }
                        ForEach(l.divisions) { d in divisionView(l, d) }
                        if l.divisions.isEmpty { Text(tr("No divisions yet.")).font(.barlow(.callout)).foregroundStyle(.secondary) }
                    } header: {
                        SectionHeading("\(l.name) · \(l.season)")
                    }
                    .listRowBackground(Theme.card)
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(16)
        .navigationTitle(org?.name ?? tr("Organization"))
        .reportMenu(org.flatMap { $0.isAdmin == true ? nil : ReportTarget(kind: "org", targetId: $0.id, name: $0.name) })
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $newLeague, onDismiss: { Task { await load() } }) { NewLeagueForm(orgId: orgId) }
        .sheet(item: $newDivisionFor, onDismiss: { Task { await load() } }) { NewDivisionForm(leagueId: $0.id) }
        .sheet(item: $newForm, onDismiss: { Task { await load() } }) { FormEditorSheet(mode: $0.mode) }
        .sheet(item: $scheduling, onDismiss: { Task { await load() } }) { ScheduleDivisionForm(division: $0) }
        .sheet(item: $scoring, onDismiss: { Task { await load() } }) { ScoreForm(match: $0) }
        .sheet(item: $moving, onDismiss: { Task { await load() } }) { MoveGameForm(match: $0) }
        .sheet(item: $rulesFor, onDismiss: { Task { await load() } }) { DivisionRulesForm(division: $0, admin: org?.isAdmin == true) }
        .sheet(item: $agentsFor, onDismiss: { Task { await load() } }) { FreeAgentsSheet(division: $0) }
        .sheet(isPresented: $addingStaff, onDismiss: { Task { await load() } }) { AddOrgStaffForm(orgId: orgId) }
        .sheet(isPresented: Binding(get: { refFor != nil }, set: { if !$0 { refFor = nil } }), onDismiss: { Task { await load() } }) {
            if let (m, sport) = refFor { AssignRefForm(match: m, refs: refs.filter { $0.sports.contains(sport) && !m.refs.map(\.userId).contains($0.userId) }) }
        }
    }

    @ViewBuilder private func divisionView(_ l: League, _ d: Division) -> some View {
        let accepted = d.teams.filter { $0.status == "accepted" }
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(d.name).font(Theme.display(20, relativeTo: .title3))
                Text("\(genders[d.gender] ?? d.gender)\(d.ageGroup.map { " · \($0)" } ?? "") · \(d.format == "single_elim" ? tr("Bracket") : tr("Round robin")) · \(accepted.count)\(d.maxTeams.map { "/\($0)" } ?? "")")
                    .font(.barlow(.caption)).foregroundStyle(.secondary)
            }
            HStack {
                Text("\(d.feeCents.map { tr("{0} a team", money($0)) } ?? tr("No fee")) · \(ageWindow(d))").font(.barlow(.caption)).foregroundStyle(.secondary)
                Spacer()
                if l.canManage { Button(tr("Fee and ages")) { rulesFor = d }.font(.barlow(.caption, .bold)).buttonStyle(.borderless) }
            }
            if l.canManage, let n = d.freeAgents, n > 0 {
                Button(trn(n, "1 player looking for a team", "{0} players looking for a team"), systemImage: "person.badge.plus") { agentsFor = d }
                    .font(.barlow(.caption, .bold)).buttonStyle(.bordered)
            }
            if let table = d.standings, table.contains(where: { $0.played > 0 }) {
                ForEach(Array(table.enumerated()), id: \.element.id) { i, r in
                    HStack {
                        Text("\(i + 1). \(r.teamName)").font(.barlow(.caption, .semibold))
                        Spacer()
                        Text(tr("{0}-{1}-{2} · {3}{4} · {5} pts", r.w, r.l, r.t, r.diff >= 0 ? "+" : "", r.diff, r.pts)).font(.barlow(.caption).monospacedDigit())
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
                            Button(tr("Accept")) { act { try await model.api.send("POST", "/divisions/\(d.id)/teams/\(t.teamId)", body: ["action": "accept"]) } }.buttonStyle(.borderedProminent)
                            Button(tr("Decline")) { act { try await model.api.send("POST", "/divisions/\(d.id)/teams/\(t.teamId)", body: ["action": "decline"]) } }.buttonStyle(.bordered)
                        } else { Kicker(tr("Waiting"), color: Theme.maybe, size: 11) }
                    } else if t.status == "declined" { Kicker(tr("Declined"), color: .secondary, size: 11) }
                    if let f = t.fee { Kicker(f == "paid" ? tr("Paid") : f == "due" ? tr("Fee due") : tr("Waived"), color: f == "due" ? Theme.cone : Theme.going, size: 10) }
                    if (t.ineligible ?? 0) > 0 { Kicker(tr("{0} over age", t.ineligible!), color: Theme.out, size: 10) }
                }
                .font(.barlow(.caption, .bold))
            }
            if l.registrationOpen && !d.scheduled {
                let mine = myTeams.filter { $0.sport == l.sport && $0.access == "staff" && !d.teams.map(\.teamId).contains($0.id) }
                ForEach(mine) { t in
                    Button(tr("Enter {0}", t.name), systemImage: "plus.circle") { act { try await model.api.send("POST", "/divisions/\(d.id)/teams", body: ["teamId": t.id]) } }
                        .font(.barlow(.caption, .bold)).buttonStyle(.borderless)
                }
            }
            if l.canManage && !d.scheduled && accepted.count >= 2 {
                Button(d.format == "single_elim" ? tr("Make the bracket") : tr("Make the schedule"), systemImage: "calendar.badge.plus") { scheduling = d }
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
            if let s = m.startsAt, m.bothKnown { Text(s.formatted(.dateTime.locale(L10n.locale).month().day().hour().minute())).font(.barlow(.caption2)).foregroundStyle(.secondary) }
            if !m.refs.isEmpty { Label(m.refs.map { $0.name + ($0.status == "requested" ? tr(" (asked)") : "") }.joined(separator: ", "), systemImage: "figure.run").font(.barlow(.caption2)) }
            if m.bothKnown && (l.canManage || org?.roles.contains("ref_coordinator") == true) {
                HStack {
                    if l.canManage { Button(tr("Score")) { scoring = m } }
                    if l.canManage && m.status != "final" && m.startsAt != nil { Button(tr("Move")) { moving = m } }
                    Button(tr("Refs")) { refFor = (m, l.sport) }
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
        } catch { self.error = error.userMessage }
    }
    private func act(_ op: @escaping () async throws -> Void) {
        Task { do { try await op(); await load(); try? await model.refreshMe() } catch { self.error = error.userMessage } }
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
                    ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(action) { Task { do { try await save(); dismiss() } catch { self.error = error.userMessage } } }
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
        FormShell(title: tr("New league"), action: tr("Create"), save: {
            try await model.api.send("POST", "/orgs/\(orgId)/leagues", body: ["name": .string(name), "sport": .string(sport), "season": .string(season)] as JSONBody)
        }) {
            TextField(tr("League name, e.g. Spring Rec Soccer"), text: $name)
            Picker(tr("Sport"), selection: $sport) { ForEach(Sport.all) { Label($0.label, systemImage: $0.symbol).tag($0.id) } }
            TextField(tr("Season, e.g. Spring 2027"), text: $season)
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
        FormShell(title: tr("New division"), action: tr("Add"), save: {
            try await model.api.send("POST", "/leagues/\(leagueId)/divisions", body: ["name": .string(name), "ageGroup": .opt(ageGroup), "gender": .string(gender), "format": .string(format), "maxTeams": .int(maxTeams)] as JSONBody)
        }) {
            TextField(tr("Division name, e.g. U10 Coed"), text: $name)
            TextField(tr("Ages, e.g. U10"), text: $ageGroup)
            Picker(tr("Who plays"), selection: $gender) { ForEach(["coed", "girls", "boys", "women", "men", "open"], id: \.self) { Text(tr($0.capitalized)).tag($0) } }
            Picker(tr("Format"), selection: $format) { Text(tr("Bracket")).tag("single_elim"); Text(tr("Round robin")).tag("round_robin") }.pickerStyle(.segmented)
            Stepper(tr("Up to {0} teams", maxTeams), value: $maxTeams, in: 2...64)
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
        FormShell(title: division.format == "single_elim" ? tr("Make the bracket") : tr("Make the schedule"), action: tr("Create"), save: {
            try await model.api.send("POST", "/divisions/\(division.id)/schedule", body: [
                "firstGameAt": .date(first), "timeZone": .string(TimeZone.current.identifier), "gameMinutes": .int(minutes), "daysBetweenRounds": .int(days), "locationName": .opt(venue), "address": .opt(address)
            ] as JSONBody)
        }) {
            DatePicker(tr("First game"), selection: $first)
            Stepper(tr("Games last {0} min", minutes), value: $minutes, in: 15...300, step: 15)
            Stepper(tr("{0} days between rounds", days), value: $days, in: 0...30)
            TextField(tr("Venue"), text: $venue)
            TextField(tr("Address"), text: $address)
            Section(footer: Text(division.format == "single_elim" ? tr("Top seeds get byes when the count isn't a power of two. Winners move on automatically, and each game goes on both teams' schedules.") : tr("Everyone plays everyone once. Each game goes on both teams' schedules."))) {}
        }
    }
}

/// The league moves a game: both teams' schedules follow, and both teams and the refs are told.
private struct MoveGameForm: View {
    @Environment(AppModel.self) private var model
    let match: LeagueMatch
    @State private var when = Date.now
    @State private var venue = ""
    var body: some View {
        FormShell(title: tr("Move game"), action: tr("Move game"), save: {
            try await model.api.send("PATCH", "/matches/\(match.id)", body: ["startsAt": .date(when), "locationName": .string(venue)] as JSONBody)
        }) {
            DatePicker(tr("New time"), selection: $when)
            TextField(tr("Venue"), text: $venue)
            Section(footer: Text(tr("Both teams, anyone subbing and the refs are told."))) {}
        }
        .onAppear { when = match.startsAt ?? .now; venue = match.locationName ?? "" }
    }
}

private struct ScoreForm: View {
    @Environment(AppModel.self) private var model
    let match: LeagueMatch
    @State private var home = 0
    @State private var away = 0
    var body: some View {
        FormShell(title: tr("Final score"), action: tr("Save"), save: {
            try await model.api.send("POST", "/matches/\(match.id)/score", body: ["homeScore": .int(home), "awayScore": .int(away)] as JSONBody)
        }) {
            Stepper("\(match.label(match.home)): \(home)", value: $home, in: 0...300)
            Stepper("\(match.label(match.away)): \(away)", value: $away, in: 0...300)
        }
        .onAppear { home = match.home.score ?? 0; away = match.away.score ?? 0 }
    }
}

/// An org admin adds someone (who already has an account) to the staff.
private struct AddOrgStaffForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let orgId: String
    @State private var email = ""
    @State private var role = "scheduler"
    @State private var error: String?
    var body: some View {
        NavigationStack {
            Form {
                TextField(tr("Their email"), text: $email).textContentType(.emailAddress).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                Picker(tr("Role"), selection: $role) {
                    ForEach(["admin", "scheduler", "ref_coordinator", "ticketing", "scanner"], id: \.self) { Text(trv($0)).tag($0) }
                }
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("Add staff"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(tr("Add")) { add() }.disabled(email.isEmpty) }
            }
        }
    }
    private func add() {
        Task {
            do {
                let _: OrgDetail = try await model.api.send("POST", "/orgs/\(orgId)/staff", body: ["email": .string(email), "role": .string(role)] as JSONBody)
                dismiss()
            } catch { self.error = error.userMessage }
        }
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
                if !match.refs.isEmpty {
                    Section(tr("On this game")) {
                        ForEach(match.refs, id: \.userId) { r in
                            HStack {
                                Text(r.name).font(.barlow(.body, .semibold))
                                Text(r.status == "requested" ? tr("Asked") : tr("Confirmed")).font(.barlow(.caption)).foregroundStyle(.secondary)
                                Spacer()
                                if let aid = r.id { Button(tr("Remove"), role: .destructive) { remove(aid) }.buttonStyle(.bordered) }
                            }
                        }
                    }
                }
                ForEach(refs) { r in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(r.name).font(.barlow(.body, .semibold))
                            Text(r.city ?? "").font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button(tr("Assign")) { place(r, "assign") }.buttonStyle(.borderedProminent)
                        Button(tr("Ask")) { place(r, "request") }.buttonStyle(.bordered)
                    }
                    .font(.barlow(.caption, .bold))
                }
                if refs.isEmpty { Text(tr("No other refs for this sport.")).foregroundStyle(.secondary) }
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle(tr("Refs: {0} vs. {1}", match.label(match.home), match.label(match.away)))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(tr("Close")) { dismiss() } } }
        }
    }
    private func remove(_ assignmentId: String) {
        Task {
            do {
                try await model.api.send("DELETE", "/refs/assignments/\(assignmentId)")
                dismiss()
            } catch { self.error = error.userMessage }
        }
    }
    private func place(_ r: RefProfile, _ mode: String) {
        Task {
            do {
                try await model.api.send("POST", "/refs/assignments", body: ["matchId": .string(match.id), "refUserId": .string(r.userId), "mode": .string(mode)] as JSONBody)
                dismiss()
            } catch { self.error = error.userMessage }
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
                    Section { TextField(tr("Fee per team ($), blank for free"), text: $fee).keyboardType(.decimalPad) } footer: {
                        Text(tr("Teams owe it when you accept them; coaches pay from the app."))
                    }
                }
                Section {
                    TextField(tr("Born on or after (YYYY-MM-DD)"), text: $after).keyboardType(.numbersAndPunctuation)
                    TextField(tr("Born on or before (YYYY-MM-DD)"), text: $before).keyboardType(.numbersAndPunctuation)
                } footer: { Text(tr("Teams with players outside this window can't enter.")) }
                ErrorBanner(message: error)
            }
            .navigationTitle(division.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(tr("Save")) { save() } }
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
                    let cents = moneyCents(fee).map { JSONValue.int($0) } ?? .null
                    try await model.api.send("PUT", "/divisions/\(division.id)/fee", body: ["feeCents": cents] as JSONBody)
                }
                try await model.api.send("PUT", "/divisions/\(division.id)/eligibility", body: ["bornAfter": JSONValue.opt(after), "bornBefore": .opt(before)] as JSONBody)
                dismiss()
            } catch { self.error = error.userMessage }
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
                        Text([f.positions ?? tr("Any position"), f.note].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                        if f.status == "placed" {
                            Kicker(tr("On {0}", f.teamName ?? tr("a team")), color: Theme.going, size: 11)
                        } else {
                            Menu(tr("Place on a team")) {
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
            .navigationTitle(tr("Looking for a team"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(tr("Done")) { dismiss() } } }
            .task { agents = (try? await model.api.get("/divisions/\(division.id)/free-agents")) ?? [] }
        }
    }

    private func place(_ f: FreeAgent, _ teamId: String) {
        Task {
            do { agents = try await model.api.send("POST", "/free-agents/\(f.id)", body: ["teamId": teamId]) } catch { self.error = error.userMessage }
        }
    }
}

/// An organization's per-player registration fee: admins set it and see who has paid; everyone else sees the price.
private struct OrgPlayerFeeSection: View {
    @Environment(AppModel.self) private var model
    let orgId: String
    let fee: OrgPlayerFee
    let admin: Bool
    let reload: () async -> Void
    @State private var editing = false
    @State private var showAll = false
    @State private var error: String?

    private var lines: [PaymentLine] { (fee.charge?.lines ?? []).sorted { ($0.status == "due" ? 0 : 1) < ($1.status == "due" ? 0 : 1) } }
    private var shown: [PaymentLine] { showAll ? lines : Array(lines.filter { $0.status == "due" }.prefix(8)) }

    var body: some View {
        Section {
            if fee.isActive, let cents = fee.feeCents, let until = fee.until {
                LabeledContent(tr("Per player"), value: money(cents))
                LabeledContent(tr("Good through"), value: until.formatted(.dateTime.locale(L10n.locale).month().day().year()))
            }
            if admin {
                Button(fee.isActive ? tr("Change") : tr("Set a fee"), systemImage: "dollarsign.circle") { editing = true }
            }
            if admin, let c = fee.charge {
                LabeledContent(tr("Registered"), value: tr("{0} of {1}", c.totals.paidLines, c.totals.lines))
                LabeledContent(tr("Collected"), value: money(c.totals.paidCents))
                ForEach(shown) { l in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(l.playerName ?? "").font(.barlow(.body, .semibold))
                            Text(l.payer).font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Menu {
                            if l.status == "due" {
                                Button(tr("Paid in cash")) { mark(l, "paid") }
                                Button(tr("Waive")) { mark(l, "waived") }
                            } else if l.status == "paid" && (l.method == "card" || l.method == "test") {
                                Button(tr("Refund"), role: .destructive) { refund(l) }
                            } else if l.status != "refunded" {
                                Button(tr("Undo")) { mark(l, "due") }
                            }
                        } label: {
                            Kicker(l.status == "paid" ? tr("Paid") : l.status == "waived" ? tr("Waived") : l.status == "refunded" ? tr("Refunded") : tr("Due"),
                                   color: l.status == "due" ? Theme.cone : Theme.going, size: 11)
                        }
                    }
                }
                if lines.count > shown.count || showAll {
                    Button(showAll ? tr("Show only who owes") : tr("Show all {0} players", lines.count)) { showAll.toggle() }
                        .font(.barlow(.subheadline))
                }
            }
            ErrorBanner(message: error)
        } header: { SectionHeading(tr("Player registration")) } footer: {
            Text(fee.isActive
                 ? tr("One payment covers a player on every team in your leagues. When it lapses, anyone still playing is asked again.")
                 : tr("Ask each player for one registration fee that covers them on any team in your leagues until a date you choose."))
                .font(.barlow(.footnote))
        }
        .listRowBackground(Theme.card)
        .sheet(isPresented: $editing) {
            OrgPlayerFeeForm(orgId: orgId, fee: fee) { await reload() }
        }
    }

    private func refund(_ l: PaymentLine) {
        Task {
            do {
                let _: Charge = try await model.api.send("POST", "/payments/\(l.id)/refund")
                error = nil
                await reload()
            } catch { self.error = error.userMessage }
        }
    }

    private func mark(_ l: PaymentLine, _ status: String) {
        Task {
            do {
                let _: Charge = try await model.api.send("PATCH", "/payments/\(l.id)", body: ["status": .string(status)] as JSONBody)
                error = nil
                await reload()
            } catch { self.error = error.userMessage }
        }
    }
}

private struct OrgPlayerFeeForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let orgId: String
    let fee: OrgPlayerFee
    let saved: () async -> Void
    @State private var amount = ""
    @State private var until = Calendar.current.date(byAdding: .month, value: 6, to: .now) ?? .now
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(tr("Fee per player ($), blank for none"), text: $amount).keyboardType(.decimalPad)
                    DatePicker(tr("Good through"), selection: $until, in: Date.now..., displayedComponents: .date)
                } footer: {
                    Text(tr("Players already registered stay covered until their date. When it passes, anyone still playing is asked again."))
                }
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("Player registration"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(tr("Save")) { save() } }
            }
            .onAppear {
                amount = fee.feeCents.map { String(format: $0 % 100 == 0 ? "%.0f" : "%.2f", Double($0) / 100) } ?? ""
                if let u = fee.until, u > .now { until = u }
            }
        }
    }

    private func save() {
        Task {
            do {
                let day = until.formatted(Date.ISO8601FormatStyle(timeZone: .current).year().month().day())
                let body: JSONBody = moneyCents(amount).map { ["feeCents": .int($0), "until": .string(day)] } ?? ["feeCents": .null]
                let _: OrgPlayerFee = try await model.api.send("PUT", "/orgs/\(orgId)/player-fee", body: body)
                await saved()
                dismiss()
            } catch { self.error = error.userMessage }
        }
    }
}
