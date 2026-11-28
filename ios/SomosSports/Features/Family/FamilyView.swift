import SwiftUI

/// Parents and guardians in the household, pushed from the Me tab.
struct GuardiansView: View {
    @Environment(AppModel.self) private var model
    @State private var invite: String?
    @State private var error: String?
    @State private var removing: Guardian?
    @State private var leaving = false

    var body: some View {
        List {
            if let h = model.household {
                Section {
                    ForEach(h.guardians) { g in
                        VStack(alignment: .leading) {
                            Text(g.name + (g.id == model.user?.id ? tr(" (you)") : "")).font(.barlow(.body, .medium))
                            Text(g.email).font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                        .swipeActions {
                            if model.user?.isGuardian == true && g.id != model.user?.id { Button(tr("Remove"), role: .destructive) { removing = g } }
                        }
                    }
                    if model.user?.isGuardian == true {
                        Button(tr("Invite another guardian"), systemImage: "person.badge.plus") { Task { await makeInvite() } }
                    }
                    if let invite {
                        ShareLink(item: "\(model.serverURL.absoluteString)/signup?invite=\(invite)",
                                  message: Text(tr("Join our household on Somos Sports"))) {
                            Label(tr("Share invite {0}", invite), systemImage: "square.and.arrow.up")
                        }
                        Button(tr("Cancel invite"), role: .destructive) { Task { await cancelInvite() } }
                    }
                    if h.guardians.count > 1 && model.user?.playerId == nil {
                        Button(tr("Leave this family"), role: .destructive) { leaving = true }
                    }
                } footer: {
                    Text(tr("Each guardian gets their own login, notifications and calendar. Nobody shares a password.") + " " + tr("An invite works once, for 14 days. Swipe a guardian to remove them."))
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .paper()
        .navigationTitle(tr("Parents & guardians"))
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(tr("Take {0} out of your family? They keep their login but no longer see or act for your kids.", removing?.name ?? ""), isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button(tr("Remove"), role: .destructive) { if let g = removing { Task { await remove(g) } } }
        }
        .confirmationDialog(tr("Leave this family? You’ll no longer see or act for these kids."), isPresented: $leaving, titleVisibility: .visible) {
            Button(tr("Leave this family"), role: .destructive) { Task { await leave() } }
        }
    }

    private func remove(_ g: Guardian) async {
        do {
            let _: Household = try await model.api.send("DELETE", "/household/guardians/\(g.id)")
            try? await model.refreshMe()
        } catch { self.error = error.userMessage }
    }

    private func leave() async {
        do {
            try await model.api.send("POST", "/household/leave")
            try? await model.refreshMe()
        } catch { self.error = error.userMessage }
    }

    private func cancelInvite() async {
        do {
            try await model.api.send("DELETE", "/household/invites")
            invite = nil
        } catch { self.error = error.userMessage }
    }

    private func makeInvite() async {
        do {
            let res: InviteCode = try await model.api.send("POST", "/household/invites")
            invite = res.code
        } catch { self.error = error.userMessage }
    }
}

struct PlayerRow: View {
    let player: Player
    var body: some View {
        HStack(spacing: 12) {
            Text(String(player.firstName.prefix(1)))
                .font(Theme.heavy(20, relativeTo: .headline)).foregroundStyle(Color(hex: player.color))
                .frame(width: 38, height: 38)
                .background(Color(hex: player.color).opacity(0.16), in: .rect(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 2) {
                Text("\(player.firstName) \(player.lastName)").font(.barlow(.headline))
                Text(player.teams.map(\.name).joined(separator: " · ").isEmpty ? tr("Not on a team yet") : player.teams.map(\.name).joined(separator: " · "))
                    .font(.barlow(.caption)).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Text(tr("Age {0}", player.age)).font(.barlow(.caption)).foregroundStyle(.secondary)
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
    @State private var editFirst = ""
    @State private var editLast = ""
    @State private var editBirthday = Date.now

    private var player: Player? { model.household?.players.first { $0.id == playerId } }
    private let swatches = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#4d7c0f"]

    var body: some View {
        if let p = player {
            Form {
                Section {
                    PlayerRow(player: p)
                    LabeledContent(tr("Account"), value: tierText(p.tier))
                }
                if model.user?.isGuardian == true && (model.user?.playerId == nil || model.user?.playerId == p.id) {
                    // The birthday decides what their login can do, so it can be corrected here.
                    Section(tr("Name and birthday")) {
                        TextField(tr("First name"), text: $editFirst)
                        TextField(tr("Last name"), text: $editLast)
                        DatePicker(tr("Birthday"), selection: $editBirthday, in: ...Date.now, displayedComponents: .date)
                        Button(tr("Save")) {
                            let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX")
                            Task { await update(["firstName": .string(editFirst), "lastName": .string(editLast), "birthdate": .string(f.string(from: editBirthday))]) }
                        }
                        .disabled(editFirst.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                    .onAppear {
                        editFirst = p.firstName; editLast = p.lastName
                        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX")
                        if let d = f.date(from: p.birthdate) { editBirthday = d }
                    }
                }
                if model.user?.isGuardian == true {
                    Section(tr("Calendar colour")) {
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
                Section {
                    NavigationLink { PlayerProfileView(playerId: p.id) } label: {
                        Label(tr("Private details"), systemImage: "lock.fill")
                    }
                } footer: { Text(tr("Contact, school, graduation, GPA and photo. Only shared with the teams you pick.")) }
                Section(tr("Teams")) {
                    ForEach(p.teams) { t in LabeledContent(t.name, value: t.jersey.map { "#\($0)" } ?? Sport.of(t.sport).label) }
                    if p.teams.isEmpty { Text(tr("On the Me tab, use a team invite code or find a team near you.")).foregroundStyle(.secondary) }
                }
                if model.user?.isGuardian == true {
                    if p.hasLogin {
                        Section(tr("Login")) {
                            LabeledContent(tr("Email"), value: p.loginEmail ?? "")
                            if p.tier == .teen {
                                Button(tr("View recent activity")) { Task { activity = try? await model.api.get("/household/players/\(p.id)/activity") } }
                            }
                            Button(tr("Remove login"), role: .destructive) {
                                Task { await act { try await model.api.send("DELETE", "/household/players/\(p.id)/login") } }
                            }
                        }
                    } else if p.consentPending == true {
                        Section {
                            Label(tr("Waiting for your consent: check your email"), systemImage: "envelope.badge")
                                .foregroundStyle(Theme.maybe)
                            Button(tr("Cancel request"), role: .destructive) {
                                Task { await act { try await model.api.send("DELETE", "/household/players/\(p.id)/login") } }
                            }
                        } header: {
                            Text(tr("{0}'s login", p.firstName))
                        } footer: {
                            Text(tr("We emailed {0} a notice and a consent link. The login is created when you confirm.", model.user?.email ?? "you"))
                        }
                    } else {
                        Section {
                            TextField(tr("{0}'s email", p.firstName), text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                            SecureField(tr("Password (8+ characters)"), text: $password)
                            if p.tier == .child {
                                Toggle(tr("I'm {0}'s parent or legal guardian and consent to a restricted account", p.firstName), isOn: $consent)
                                    .font(.barlow(.footnote))
                            }
                            Button(p.tier == .child ? tr("Email me the consent request") : tr("Create login")) {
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
                            Text(tr("Give {0} a login", p.firstName))
                        } footer: {
                            if p.tier == .child && model.user?.emailVerified == false {
                                Text(tr("Confirm your own email address first (Settings): the consent request is sent there."))
                            } else {
                                Text(p.tier == .child
                                     ? tr("Under 13: schedule only, with no messaging or RSVPs. US law (COPPA) needs your verified consent: we'll email you a notice and a link, and create the login when you confirm.")
                                     : tr("13–17: team chat and RSVPs. You can see their activity, and you're copied on any message from an adult."))
                            }
                        }
                    }
                    if let activity {
                        Section(tr("Recent RSVPs")) {
                            ForEach(activity.rsvps, id: \.eventId) { r in
                                LabeledContent(r.label, value: tr(r.status == "yes" ? tr("Going") : r.status == "no" ? tr("Out") : tr("Maybe")))
                            }
                            if activity.rsvps.isEmpty { Text(tr("None yet")).foregroundStyle(.secondary) }
                        }
                        Section(tr("Recent messages")) {
                            ForEach(activity.messages, id: \.id) { m in
                                VStack(alignment: .leading) {
                                    Text(m.body)
                                    Text(m.channelName.isEmpty ? tr("Direct message") : m.channelName).font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                            if activity.messages.isEmpty { Text(tr("None yet")).foregroundStyle(.secondary) }
                        }
                    }
                    Section {
                        Button(tr("Remove {0} from household", p.firstName), role: .destructive) { confirmRemove = true }
                    }
                }
                ErrorBanner(message: error)
            }
            .navigationTitle(p.firstName)
            .confirmationDialog(tr("Remove {0}? Their RSVPs and team spots are removed too.", p.firstName), isPresented: $confirmRemove, titleVisibility: .visible) {
                Button(tr("Remove"), role: .destructive) {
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
        case .child: tr("Under 13 · parent-managed")
        case .teen: tr("13–17 · own login allowed")
        case .adult: tr("18+ · full account")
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
        } catch { self.error = error.userMessage }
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
                TextField(tr("First name"), text: $firstName)
                TextField(tr("Last name"), text: $lastName)
                DatePicker(tr("Birthday"), selection: $birthdate, in: ...Date.now, displayedComponents: .date)
                Section(footer: Text(tr("Add each child once. They can join any number of teams, sports and clubs."))) {}
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("Add a player"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Add")) {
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
                            } catch { self.error = error.userMessage }
                        }
                    }
                    .disabled(firstName.isEmpty)
                }
            }
        }
    }
}
