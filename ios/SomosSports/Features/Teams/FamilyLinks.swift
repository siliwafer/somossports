import SwiftUI

// MARK: - Models

nonisolated struct TeamFamilies: Codable, Sendable, Hashable {
    let total: Int
    let linked: Int
}

nonisolated struct LinkPlayerName: Codable, Sendable, Hashable {
    let firstName: String
    let lastName: String
}

/// A family a roster import brought in, as the coach sees it.
nonisolated struct FamilyLinkItem: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let teamId: String
    let code: String
    let url: String
    let guardianName: String?
    let guardianEmail: String?
    let players: [LinkPlayerName]
    let status: String
    let sentAt: Date?
    let linkedName: String?
}

nonisolated struct FamilyLinksResponse: Codable, Sendable {
    let teamName: String
    let links: [FamilyLinkItem]
}

nonisolated struct SendAllResponse: Codable, Sendable {
    let sent: Int
    let links: [FamilyLinkItem]
}

nonisolated struct LinkKid: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let firstName: String
    let lastName: String
    let birthdate: String
}

/// What a parent sees when they open a family link.
nonisolated struct FamilyLinkPreview: Codable, Sendable {
    let code: String
    let teamId: String
    let teamName: String
    let from: String
    let status: String
    let linkedToYou: Bool
    let players: [LinkKid]
    let yours: [LinkKid]
    let suggested: [String: String?]
    let canLink: Bool
    /// Why you can't link it yet (confirm your email; sent to a different address).
    var blockedReason: String? = nil
}

nonisolated struct LinkAccepted: Codable, Sendable {
    let teamId: String
}

private func kidNames(_ ps: [String]) -> String { ps.joined(separator: " & ") }

private func ageOf(_ birthdate: String) -> Int? {
    let f = DateFormatter()
    f.dateFormat = "yyyy-MM-dd"
    f.locale = Locale(identifier: "en_US_POSIX")
    guard let d = f.date(from: birthdate) else { return nil }
    return Calendar.current.dateComponents([.year], from: d, to: .now).year
}

// MARK: - Coaches: the team's imported families

/// Families a roster import brought in, and whether each has linked a parent's account.
/// Fix an email, send or resend the invite, or share the link some other way.
struct FamiliesView: View {
    @Environment(AppModel.self) private var model
    let teamId: String
    @State private var data: FamilyLinksResponse?
    @State private var error: String?
    @State private var notice: String?
    @State private var editing: FamilyLinkItem?
    @State private var busy = false

    private var unsent: Int { data?.links.filter { $0.status == "unsent" && $0.guardianEmail != nil }.count ?? 0 }

    var body: some View {
        List {
            Section {
                Text(tr("Imported players are on the team already. Each family gets a link: new parents sign up with it and their kids are waiting; parents who already use Somos Sports confirm which kids are theirs."))
                    .font(.barlow(.callout)).foregroundStyle(.secondary)
                    .listRowBackground(Color.clear)
                if let notice { Text(notice).font(.barlow(.callout)).foregroundStyle(Theme.going).listRowBackground(Color.clear) }
                if let error { Text(error).font(.barlow(.callout)).foregroundStyle(.red).listRowBackground(Color.clear) }
            }
            if let d = data {
                if d.links.isEmpty {
                    Text(tr("No imported families on this team yet.")).listRowBackground(Theme.card)
                } else {
                    if unsent > 0 {
                        Section {
                            Button(unsent == 1 ? tr("Invite 1 family") : tr("Invite {0} families", unsent), systemImage: "paperplane") { sendAll() }
                                .font(.barlow(.body, .semibold)).disabled(busy)
                        }
                        .listRowBackground(Theme.card)
                    }
                    Section {
                        ForEach(d.links) { l in row(l) }
                    } header: {
                        SectionHeading(tr("{0} of {1} linked", d.links.filter { $0.status == "linked" }.count, d.links.count))
                    } footer: {
                        Text(tr("Copy a family’s link to send it by text or another app. Anyone with the link can link those kids to their account, so send it only to their family.")).font(.barlow(.footnote))
                    }
                    .listRowBackground(Theme.card)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden)
        .navigationTitle(tr("Imported families"))
        .task { await load() }
        .refreshable { await load() }
        .sheet(item: $editing) { l in
            EditFamilySheet(link: l) { updated, andSend in
                replace(updated)
                if andSend, updated.guardianEmail != nil, updated.status == "unsent" { send(updated) }
            }
        }
    }

    private func row(_ l: FamilyLinkItem) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(l.players.map { "\($0.firstName) \($0.lastName)".trimmingCharacters(in: .whitespaces) }.joined(separator: ", "))
                        .font(.barlow(.body, .semibold))
                    Text([l.guardianName, l.guardianEmail].compactMap { $0 }.joined(separator: " · ").ifEmpty(tr("No parent or guardian listed")))
                        .font(.barlow(.caption)).foregroundStyle(.secondary)
                }
                Spacer()
                Kicker(statusText(l), color: statusColor(l), size: 11)
            }
            if l.status != "linked" {
                HStack(spacing: 10) {
                    if l.guardianEmail != nil {
                        Button(l.status == "unsent" ? tr("Send invite") : tr("Send again")) { send(l) }
                            .buttonStyle(.bordered).disabled(busy)
                    }
                    Button(l.guardianEmail == nil ? tr("Add email") : tr("Change email")) { editing = l }
                        .buttonStyle(.bordered)
                    if let url = URL(string: l.url) {
                        ShareLink(item: url, message: Text(tr("{0} added {1} to {2}", model.user?.name ?? "", kidNames(l.players.map(\.firstName)), data?.teamName ?? ""))) {
                            Label(tr("Share link"), systemImage: "square.and.arrow.up")
                        }
                        .buttonStyle(.borderless)
                    }
                }
                .font(.barlow(.caption, .bold))
            }
        }
        .padding(.vertical, 4)
    }

    private func statusText(_ l: FamilyLinkItem) -> String {
        switch l.status {
        case "linked": tr("Linked to {0}", l.linkedName ?? tr("an account"))
        case "invited": tr("Invited {0}", l.sentAt.map { $0.formatted(.relative(presentation: .named).locale(L10n.locale)) } ?? "")
        case "declined": tr("Said these aren’t their kids")
        default: l.guardianEmail == nil ? tr("No email") : tr("Not invited yet")
        }
    }

    private func statusColor(_ l: FamilyLinkItem) -> Color {
        switch l.status {
        case "linked": Theme.going
        case "invited": Theme.cone
        case "declined": Theme.maybe
        default: .secondary
        }
    }

    private func replace(_ l: FamilyLinkItem) {
        guard let d = data else { return }
        data = FamilyLinksResponse(teamName: d.teamName, links: d.links.map { $0.id == l.id ? l : $0 })
    }

    private func load() async {
        do { data = try await model.api.get("/teams/\(teamId)/families") } catch { self.error = error.userMessage }
    }

    private func send(_ l: FamilyLinkItem) {
        busy = true; error = nil; notice = nil
        Task {
            defer { busy = false }
            do {
                let updated: FamilyLinkItem = try await model.api.send("POST", "/families/\(l.id)/send")
                replace(updated)
                notice = tr("Sent to {0}", l.guardianEmail ?? "")
            } catch { self.error = error.userMessage }
        }
    }

    private func sendAll() {
        busy = true; error = nil; notice = nil
        Task {
            defer { busy = false }
            do {
                let r: SendAllResponse = try await model.api.send("POST", "/teams/\(teamId)/families/send")
                if let d = data { data = FamilyLinksResponse(teamName: d.teamName, links: r.links) }
                notice = r.sent == 1 ? tr("Emailed 1 family") : tr("Emailed {0} families", r.sent)
            } catch { self.error = error.userMessage }
        }
    }
}

private struct EditFamilySheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let link: FamilyLinkItem
    let onSaved: (FamilyLinkItem, Bool) -> Void
    @State private var name = ""
    @State private var email = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(tr("Parent or guardian"), text: $name).textContentType(.name)
                    TextField(tr("Email"), text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                } footer: {
                    if let error { Text(error).foregroundStyle(.red) }
                }
                Section {
                    Button(tr("Save and send")) { save(andSend: true) }.disabled(busy || email.isEmpty)
                    Button(tr("Save")) { save(andSend: false) }.disabled(busy)
                }
            }
            .navigationTitle(link.players.map(\.firstName).joined(separator: " & "))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } } }
            .onAppear { name = link.guardianName ?? ""; email = link.guardianEmail ?? "" }
        }
        .presentationDetents([.medium])
    }

    private func save(andSend: Bool) {
        busy = true; error = nil
        Task {
            defer { busy = false }
            do {
                let updated: FamilyLinkItem = try await model.api.send("PATCH", "/families/\(link.id)", body: ["guardianName": name, "guardianEmail": email.trimmingCharacters(in: .whitespaces)])
                onSaved(updated, andSend)
                dismiss()
            } catch { self.error = error.userMessage }
        }
    }
}

// MARK: - Parents: link the family to your account

/// Opened from the coach's email, a notification or Needs you. Say which imported kid
/// is which of yours (or new), then link; with no kids yet they simply join your family.
struct FamilyLinkView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let code: String
    @State private var preview: FamilyLinkPreview?
    @State private var matches: [String: String] = [:]
    @State private var error: String?
    @State private var busy = false
    @State private var declined = false
    @State private var askDecline = false

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red).listRowBackground(Color.clear) }
            if let p = preview {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(p.teamName).font(Theme.display(28, relativeTo: .title))
                        if !p.players.isEmpty {
                            Text(tr("{0} added {1} to the team", p.from.isEmpty ? tr("The coach") : p.from, kidNames(p.players.map(\.firstName))))
                                .font(.barlow(.callout)).foregroundStyle(.secondary)
                        }
                    }
                    .listRowBackground(Color.clear)
                }
                if declined {
                    Text(tr("Thanks. We’ve let the coach know.")).listRowBackground(Theme.card)
                } else if p.status == "linked" {
                    Text(p.linkedToYou ? tr("Your family is linked to {0}.", p.teamName) : tr("Someone already linked this family. If they’re yours too, ask them to invite you from Family."))
                        .listRowBackground(Theme.card)
                    if p.linkedToYou { Button(tr("Go to the team")) { model.open(.team(p.teamId)) }.listRowBackground(Theme.card) }
                } else if !p.canLink {
                    Text(p.blockedReason ?? tr("Ask a parent or guardian to open this link and link the family.")).listRowBackground(Theme.card)
                } else {
                    Section {
                        ForEach(p.players) { k in
                            if p.yours.isEmpty {
                                HStack {
                                    Text("\(k.firstName) \(k.lastName)").font(.barlow(.body, .semibold))
                                    Spacer()
                                    if let a = ageOf(k.birthdate) { Text(tr("age {0}", a)).font(.barlow(.caption)).foregroundStyle(.secondary) }
                                }
                            } else {
                                Picker(selection: binding(k.id)) {
                                    Text(tr("Add as a new player")).tag("")
                                    ForEach(p.yours) { m in
                                        Text(tr("This is {0}", "\(m.firstName) \(m.lastName)".trimmingCharacters(in: .whitespaces))).tag(m.id)
                                            .disabled(matches.contains { $0.key != k.id && $0.value == m.id })
                                    }
                                } label: {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("\(k.firstName) \(k.lastName)").font(.barlow(.body, .semibold))
                                        if let a = ageOf(k.birthdate) { Text(tr("age {0}", a)).font(.barlow(.caption)).foregroundStyle(.secondary) }
                                    }
                                }
                            }
                        }
                    } header: {
                        Text(p.yours.isEmpty ? tr("These players will be added to your family:") : tr("Is each player already in your family? Pick them so you don’t end up with two of the same kid."))
                            .font(.barlow(.callout)).foregroundStyle(.secondary).textCase(nil)
                    }
                    .listRowBackground(Theme.card)
                    Section {
                        Button(p.yours.isEmpty ? tr("Add to my family") : tr("Link to my family")) { link() }
                            .font(.barlow(.body, .bold)).disabled(busy)
                        Button(tr("These aren’t my kids"), role: .destructive) { askDecline = true }.disabled(busy)
                    }
                    .listRowBackground(Theme.card)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden)
        .navigationTitle(tr("Link your family"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .confirmationDialog(tr("Tell the coach these aren’t your kids?"), isPresented: $askDecline, titleVisibility: .visible) {
            Button(tr("These aren’t my kids"), role: .destructive) { decline() }
        }
    }

    private func binding(_ id: String) -> Binding<String> {
        Binding(get: { matches[id] ?? "" }, set: { matches[id] = $0 })
    }

    private func load() async {
        do {
            let p: FamilyLinkPreview = try await model.api.get("/links/\(code)")
            preview = p
            matches = Dictionary(uniqueKeysWithValues: p.players.map { ($0.id, (p.suggested[$0.id] ?? nil) ?? "") })
        } catch { self.error = error.userMessage }
    }

    private func link() {
        busy = true; error = nil
        Task {
            defer { busy = false }
            do {
                let body = ["matches": matches.mapValues { $0.isEmpty ? nil : $0 }]
                let r: LinkAccepted = try await model.api.send("POST", "/links/\(code)/accept", body: body)
                try? await model.refreshMe()
                await model.refreshNeeds()
                model.open(.team(r.teamId))
            } catch { self.error = error.userMessage }
        }
    }

    private func decline() {
        busy = true; error = nil
        Task {
            defer { busy = false }
            do {
                try await model.api.send("POST", "/links/\(code)/decline")
                declined = true
                await model.refreshNeeds()
            } catch { self.error = error.userMessage }
        }
    }
}
