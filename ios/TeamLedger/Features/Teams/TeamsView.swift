import SwiftUI

struct TeamsView: View {
    @Environment(AppModel.self) private var model
    @State private var code = ""
    @State private var joining: String?
    @State private var creating = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack {
                        TextField("Invite code, e.g. K7Q-4MZ", text: $code)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                        Button("Join") { joining = code.trimmingCharacters(in: .whitespaces).uppercased() }
                            .disabled(code.isEmpty)
                    }
                } footer: {
                    Text("Coaches share a code for each team. Each guardian joins with their own login.")
                }
                Section("Your teams") {
                    ForEach(model.teams) { t in
                        NavigationLink(value: TeamRoute(id: t.id)) {
                            HStack(spacing: 12) {
                                RoundedRectangle(cornerRadius: 3).fill(Color(hex: t.color)).frame(width: 6, height: 36)
                                VStack(alignment: .leading) {
                                    Text(t.name).font(.headline)
                                    Text("\(t.sport.capitalized) · \(t.season)\(t.clubName.map { " · \($0)" } ?? "")")
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Text(t.access == "staff" ? "Coach" : t.access.capitalized).font(.caption.bold()).foregroundStyle(.tint)
                            }
                        }
                    }
                    if model.teams.isEmpty { Text("No teams yet.").foregroundStyle(.secondary) }
                }
                if !model.clubs.isEmpty {
                    Section("Clubs") {
                        ForEach(model.clubs) { c in
                            Label("\(c.name) · \(c.roles.map(\.capitalized).joined(separator: ", "))", systemImage: "building.2")
                        }
                    }
                }
            }
            .navigationTitle("Teams")
            .navigationDestination(for: TeamRoute.self) { TeamDetailView(teamId: $0.id).paper() }
            .navigationDestination(for: EventRoute.self) { EventDetailView(eventId: $0.id).paper() }
            .toolbar {
                if model.user?.tier == .adult {
                    ToolbarItem(placement: .topBarTrailing) { Button("Create team", systemImage: "plus") { creating = true } }
                }
            }
            .refreshable { try? await model.refreshMe() }
            .sheet(item: Binding(get: { joining.map(IdentifiedString.init) }, set: { joining = $0?.value })) { c in
                JoinTeamView(code: c.value) { code = "" }
            }
            .sheet(isPresented: $creating) { CreateTeamView() }
        }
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
                Section(header: Text("Which of your players are on this team?")) {
                    ForEach(model.household?.players ?? []) { p in
                        Toggle(isOn: Binding(get: { chosen.contains(p.id) }, set: { if $0 { chosen.insert(p.id) } else { chosen.remove(p.id) } })) {
                            HStack { KidDot(hex: p.color); Text("\(p.firstName) \(p.lastName)") }
                        }
                    }
                    if model.household?.players.isEmpty ?? true {
                        Text("Add your kids on the Family tab first. Coaches can join with no players selected.")
                            .foregroundStyle(.secondary)
                    }
                }
                ErrorBanner(message: error)
            }
            .navigationTitle("Join \(code)")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Join") {
                        Task {
                            do {
                                let _: AcceptResult = try await model.api.send("POST", "/invites/accept", body: ["code": .string(code), "playerIds": JSONValue.array(chosen.map { .string($0) })])
                                try? await model.refreshMe()
                                onDone()
                                dismiss()
                            } catch { self.error = error.localizedDescription }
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
    @State private var season = ""
    @State private var ageGroup = ""
    @State private var error: String?
    private let sports = ["soccer", "basketball", "baseball", "softball", "volleyball", "hockey", "lacrosse", "football", "swimming", "other"]

    var body: some View {
        NavigationStack {
            Form {
                TextField("Team name", text: $name)
                Picker("Sport", selection: $sport) { ForEach(sports, id: \.self) { Text($0.capitalized) } }
                TextField("Season, e.g. Fall 2026", text: $season)
                TextField("Age group, e.g. U12", text: $ageGroup)
                Section(footer: Text("You'll get an invite code for families. Team chat, a parents-only thread and an announcements channel are created for you.")) {}
                ErrorBanner(message: error)
            }
            .navigationTitle("New team")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        Task {
                            do {
                                let _: Team = try await model.api.send("POST", "/teams", body: ["name": .string(name), "sport": .string(sport), "season": .string(season), "ageGroup": JSONValue.opt(ageGroup)])
                                try? await model.refreshMe()
                                dismiss()
                            } catch { self.error = error.localizedDescription }
                        }
                    }
                    .disabled(name.isEmpty || season.isEmpty)
                }
            }
        }
    }
}

struct TeamDetailView: View {
    @Environment(AppModel.self) private var model
    let teamId: String
    @State private var team: Team?
    @State private var events: [TeamEvent] = []
    @State private var error: String?
    @State private var addingEvent = false

    var body: some View {
        List {
            if let t = team {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(t.name).font(.title2.bold())
                        Text("\(t.sport.capitalized) · \(t.season)\(t.ageGroup.map { " · \($0)" } ?? "")").foregroundStyle(.secondary)
                    }
                    .listRowBackground(Color(hex: t.color).opacity(0.12))
                }
                if let code = t.familyInviteCode {
                    Section("Invite") {
                        LabeledContent("Family code") {
                            Text(code).font(.title3.monospaced().bold()).textSelection(.enabled)
                        }
                        ShareLink(item: "\(model.serverURL.absoluteString)/join/\(code)", message: Text("Join \(t.name) on TeamLedger")) {
                            Label("Share invite link", systemImage: "square.and.arrow.up")
                        }
                        if let staff = t.staffInviteCode {
                            LabeledContent("Coach code") { Text(staff).monospaced().textSelection(.enabled) }
                        }
                    }
                }
                Section("Upcoming") {
                    ForEach(events.prefix(10)) { e in
                        NavigationLink(value: EventRoute(id: e.id)) {
                            VStack(alignment: .leading) {
                                Text(e.displayTitle).font(.subheadline.weight(.semibold)).strikethrough(e.isCancelled)
                                Text(e.startsAt.formatted(.dateTime.weekday().month().day().hour().minute())).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                    if t.canManage { Button("Add event", systemImage: "plus") { addingEvent = true } }
                }
                Section("Roster (\(t.roster.count))") {
                    ForEach(t.roster) { r in
                        HStack {
                            Text(r.jersey.map { "#\($0)" } ?? "").monospacedDigit().frame(width: 36, alignment: .leading).foregroundStyle(.secondary)
                            VStack(alignment: .leading) {
                                Text("\(r.firstName) \(r.lastName)")
                                Text(r.guardians.map(\.name).joined(separator: ", ")).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                Section("Staff") {
                    ForEach(t.staff) { s in LabeledContent(s.name, value: s.role.capitalized) }
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(team?.name ?? "Team")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $addingEvent, onDismiss: { Task { await load() } }) {
            if let t = team { EventFormView(teams: model.teams.filter { $0.id == t.id }, existing: nil) }
        }
    }

    private func load() async {
        do {
            async let t: Team = model.api.get("/teams/\(teamId)")
            async let e: [TeamEvent] = model.api.get("/events?scope=team&scopeId=\(teamId)")
            team = try await t
            events = try await e
        } catch { self.error = error.localizedDescription }
    }
}
