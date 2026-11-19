import SwiftUI

struct FamilyView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false
    @State private var invite: String?
    @State private var loginFor: Player?
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                if let h = model.household {
                    Section("Kids") {
                        ForEach(h.players) { p in
                            NavigationLink(value: p) { PlayerRow(player: p) }
                        }
                        if model.user?.isGuardian == true {
                            Button("Add a player", systemImage: "plus") { adding = true }
                        }
                    }
                    Section {
                        ForEach(h.guardians) { g in
                            VStack(alignment: .leading) {
                                Text(g.name + (g.id == model.user?.id ? " (you)" : ""))
                                Text(g.email).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        if model.user?.isGuardian == true {
                            Button("Invite another guardian", systemImage: "person.badge.plus") { Task { await makeInvite() } }
                        }
                        if let invite {
                            ShareLink(item: "\(model.serverURL.absoluteString)/signup?invite=\(invite)",
                                      message: Text("Join our household on TeamLedger")) {
                                Label("Share invite \(invite)", systemImage: "square.and.arrow.up")
                            }
                        }
                    } header: {
                        Text("Parents & guardians")
                    } footer: {
                        Text("Each guardian gets their own login, notifications and calendar. Nobody shares a password.")
                    }
                }
                ErrorBanner(message: error).listRowBackground(Color.clear)
            }
            .navigationTitle(model.household?.name ?? "Family")
            .navigationDestination(for: Player.self) { PlayerDetailView(playerId: $0.id).paper() }
            .refreshable { try? await model.refreshMe() }
            .sheet(isPresented: $adding) { AddPlayerView() }
        }
    }

    private func makeInvite() async {
        do {
            let res: InviteCode = try await model.api.send("POST", "/household/invites")
            invite = res.code
        } catch { self.error = error.localizedDescription }
    }
}

struct PlayerRow: View {
    let player: Player
    var body: some View {
        HStack(spacing: 12) {
            Text(String(player.firstName.prefix(1)))
                .font(.headline).foregroundStyle(.white)
                .frame(width: 36, height: 36)
                .background(Color(hex: player.color), in: .circle)
            VStack(alignment: .leading, spacing: 2) {
                Text("\(player.firstName) \(player.lastName)").font(.headline)
                Text(player.teams.map(\.name).joined(separator: " · ").isEmpty ? "Not on a team yet" : player.teams.map(\.name).joined(separator: " · "))
                    .font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Text("Age \(player.age)").font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct PlayerDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let playerId: String
    @State private var email = ""
    @State private var password = ""
    @State private var consent = false
    @State private var activity: TeenActivity?
    @State private var error: String?
    @State private var confirmRemove = false

    private var player: Player? { model.household?.players.first { $0.id == playerId } }
    private let swatches = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#4d7c0f"]

    var body: some View {
        if let p = player {
            Form {
                Section {
                    PlayerRow(player: p)
                    LabeledContent("Account", value: tierText(p.tier))
                }
                if model.user?.isGuardian == true {
                    Section("Calendar colour") {
                        HStack {
                            ForEach(swatches, id: \.self) { hex in
                                Button {
                                    Task { await update(["color": .string(hex)]) }
                                } label: {
                                    Circle().fill(Color(hex: hex)).frame(width: 28, height: 28)
                                        .overlay(Circle().strokeBorder(.primary, lineWidth: p.color == hex ? 3 : 0))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                Section("Teams") {
                    ForEach(p.teams) { t in LabeledContent(t.name, value: t.jersey.map { "#\($0)" } ?? t.sport.capitalized) }
                    if p.teams.isEmpty { Text("Use a team invite code on the Teams tab.").foregroundStyle(.secondary) }
                }
                if model.user?.isGuardian == true {
                    if p.hasLogin {
                        Section("Login") {
                            LabeledContent("Email", value: p.loginEmail ?? "")
                            if p.tier == .teen {
                                Button("View recent activity") { Task { activity = try? await model.api.get("/household/players/\(p.id)/activity") } }
                            }
                            Button("Remove login", role: .destructive) {
                                Task { await act { try await model.api.send("DELETE", "/household/players/\(p.id)/login") } }
                            }
                        }
                    } else if p.consentPending == true {
                        Section {
                            Label("Waiting for your consent: check your email", systemImage: "envelope.badge")
                                .foregroundStyle(Theme.maybe)
                            Button("Cancel request", role: .destructive) {
                                Task { await act { try await model.api.send("DELETE", "/household/players/\(p.id)/login") } }
                            }
                        } header: {
                            Text("\(p.firstName)'s login")
                        } footer: {
                            Text("We emailed \(model.user?.email ?? "you") a notice and a consent link. The login is created when you confirm.")
                        }
                    } else {
                        Section {
                            TextField("\(p.firstName)'s email", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                            SecureField("Password (8+ characters)", text: $password)
                            if p.tier == .child {
                                Toggle("I'm \(p.firstName)'s parent or legal guardian and consent to a restricted account", isOn: $consent)
                                    .font(.footnote)
                            }
                            Button(p.tier == .child ? "Email me the consent request" : "Create login") {
                                Task {
                                    await act {
                                        let body: JSONBody = ["email": .string(email), "password": .string(password), "parentalConsent": .bool(consent)]
                                        let _: Player = try await model.api.send("POST", "/household/players/\(p.id)/login", body: body)
                                        email = ""; password = ""; consent = false
                                    }
                                }
                            }
                            .disabled(email.isEmpty || password.count < 8 || (p.tier == .child && !consent) || (p.tier == .child && model.user?.emailVerified == false))
                        } header: {
                            Text("Give \(p.firstName) a login")
                        } footer: {
                            if p.tier == .child && model.user?.emailVerified == false {
                                Text("Confirm your own email address first (Settings): the consent request is sent there.")
                            } else {
                                Text(p.tier == .child
                                     ? "Under 13: schedule only, with no messaging or RSVPs. US law (COPPA) needs your verified consent: we'll email you a notice and a link, and create the login when you confirm."
                                     : "13–17: team chat and RSVPs. You can see their activity, and you're copied on any message from an adult.")
                            }
                        }
                    }
                    if let activity {
                        Section("Recent RSVPs") {
                            ForEach(activity.rsvps, id: \.eventId) { r in
                                LabeledContent(r.label, value: r.status.capitalized)
                            }
                            if activity.rsvps.isEmpty { Text("None yet").foregroundStyle(.secondary) }
                        }
                        Section("Recent messages") {
                            ForEach(activity.messages, id: \.id) { m in
                                VStack(alignment: .leading) {
                                    Text(m.body)
                                    Text(m.channelName.isEmpty ? "Direct message" : m.channelName).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            if activity.messages.isEmpty { Text("None yet").foregroundStyle(.secondary) }
                        }
                    }
                    Section {
                        Button("Remove \(p.firstName) from household", role: .destructive) { confirmRemove = true }
                    }
                }
                ErrorBanner(message: error)
            }
            .navigationTitle(p.firstName)
            .confirmationDialog("Remove \(p.firstName)? Their RSVPs and team spots are removed too.", isPresented: $confirmRemove, titleVisibility: .visible) {
                Button("Remove", role: .destructive) {
                    Task {
                        await act { try await model.api.send("DELETE", "/household/players/\(p.id)") }
                        dismiss()
                    }
                }
            }
        }
    }

    private func tierText(_ t: Tier) -> String {
        switch t {
        case .child: "Under 13 · parent-managed"
        case .teen: "13–17 · own login allowed"
        case .adult: "18+ · full account"
        }
    }

    private func update(_ body: JSONBody) async {
        await act { let _: Player = try await model.api.send("PATCH", "/household/players/\(playerId)", body: body) }
    }

    private func act(_ op: () async throws -> Void) async {
        do {
            try await op()
            try await model.refreshMe()
            error = nil
        } catch { self.error = error.localizedDescription }
    }
}

nonisolated struct TeenActivity: Decodable, Sendable {
    struct R: Decodable, Sendable { let eventId: String; let status: String; let label: String }
    struct M: Decodable, Sendable { let id: String; let body: String; let channelName: String }
    let rsvps: [R]
    let messages: [M]
}

struct AddPlayerView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var firstName = ""
    @State private var lastName = ""
    @State private var birthdate = Calendar.current.date(byAdding: .year, value: -10, to: .now) ?? .now
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                TextField("First name", text: $firstName)
                TextField("Last name", text: $lastName)
                DatePicker("Birthday", selection: $birthdate, in: ...Date.now, displayedComponents: .date)
                Section(footer: Text("Add each child once. They can join any number of teams, sports and clubs.")) {}
                ErrorBanner(message: error)
            }
            .navigationTitle("Add a player")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        Task {
                            do {
                                let f = DateFormatter()
                                f.calendar = Calendar(identifier: .gregorian)
                                f.dateFormat = "yyyy-MM-dd"
                                let _: Player = try await model.api.send("POST", "/household/players", body: [
                                    "firstName": .string(firstName), "lastName": JSONValue.opt(lastName), "birthdate": .string(f.string(from: birthdate))
                                ])
                                try? await model.refreshMe()
                                dismiss()
                            } catch { self.error = error.localizedDescription }
                        }
                    }
                    .disabled(firstName.isEmpty)
                }
            }
        }
    }
}
