import SwiftUI

/// Everything about you in one place: your teams, your family, your clubs and settings.
struct MeView: View {
    @Environment(AppModel.self) private var model
    @State private var showRoles = false
    @State private var showNotifications = false
    @State private var showNeeds = false
    /// Runs a team, club or league, so can bring data over from another app.
    @State private var canImport = false
    @State private var verificationSent = false
    @State private var askingCode = false
    @State private var code = ""
    @State private var joining: String?
    @State private var creating = false
    @State private var addingPlayer = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                if let u = model.user {
                    Section {
                        ProfileHeader(user: u, household: model.household.map { familyName($0.name) })
                            .listRowBackground(Theme.card)
                        if u.emailVerified == false {
                            Button(verificationSent ? tr("Sent: check your inbox") : tr("Email not confirmed · Resend"), systemImage: "exclamationmark.circle") {
                                Task {
                                    do { try await model.resendVerification(); verificationSent = true } catch { self.error = error.userMessage }
                                }
                            }
                            .foregroundStyle(Theme.maybe)
                            .disabled(verificationSent)
                            .listRowBackground(Theme.card)
                        }
                        Button { showNotifications = true } label: {
                            HStack {
                                Label(tr("Notifications"), systemImage: "bell")
                                Spacer()
                                if model.unreadNotifications > 0 { CountPill(n: model.unreadNotifications) }
                            }
                        }
                        .foregroundStyle(.primary)
                        .listRowBackground(Theme.card)
                        Button { showNeeds = true } label: {
                            HStack {
                                Label(tr("Needs you"), systemImage: "exclamationmark.circle")
                                Spacer()
                                if !model.needs.isEmpty { CountPill(n: model.needs.count) }
                                else { Text(tr("All caught up")).font(.barlow(.caption)).foregroundStyle(.secondary) }
                            }
                        }
                        .foregroundStyle(.primary)
                        .listRowBackground(Theme.card)
                    }

                    Section {
                        ForEach(model.teams) { t in
                            NavigationLink(value: TeamRoute(id: t.id)) { TeamRow(team: t, players: model.household?.players ?? []) }
                                .listRowBackground(Theme.card)
                        }
                        if model.teams.isEmpty {
                            Text(tr("Not on a team yet. Enter the code your coach sent, or find a team near you."))
                                .font(.barlow(.callout)).foregroundStyle(.secondary)
                                .listRowBackground(Theme.card)
                        }
                        ActionRow(title: tr("Join with an invite code"), symbol: "ticket") { askingCode = true }
                        NavigationLink {
                            DiscoverView()
                        } label: {
                            Label(tr("Find a team near you"), systemImage: "magnifyingglass").font(.barlow(.body, .medium))
                        }
                        .foregroundStyle(Theme.pitch)
                        .listRowBackground(Theme.card)
                        if u.tier == .adult {
                            ActionRow(title: tr("Start a team"), symbol: "plus") { creating = true }
                        }
                    } header: {
                        SectionHeading(tr("Your teams"), count: model.teams.count)
                    }

                    if let h = model.household {
                        Section {
                            ForEach(h.players) { p in
                                NavigationLink(value: p) { PlayerRow(player: p) }
                                    .listRowBackground(Theme.card)
                            }
                            if u.isGuardian {
                                ActionRow(title: tr("Add a player"), symbol: "person.badge.plus") { addingPlayer = true }
                            }
                            NavigationLink {
                                GuardiansView()
                            } label: {
                                LabeledContent {
                                    Text("\(h.guardians.count)").font(.barlow(.subheadline))
                                } label: {
                                    Label(tr("Parents & guardians"), systemImage: "person.2").font(.barlow(.body))
                                }
                            }
                            .listRowBackground(Theme.card)
                        } header: {
                            SectionHeading(familyName(h.name))
                        }
                    }

                    if !model.clubs.isEmpty {
                        Section {
                            ForEach(model.clubs) { c in
                                HStack(spacing: 12) {
                                    Image(systemName: "building.2.fill").foregroundStyle(Theme.pitch)
                                        .frame(width: 34, height: 34).background(Theme.pitch.opacity(0.12), in: .rect(cornerRadius: 8))
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(c.name).font(.barlow(.body, .semibold))
                                        Text(c.roles.map { tr($0.capitalized) }.joined(separator: ", ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                                    }
                                }
                                .listRowBackground(Theme.card)
                            }
                        } header: {
                            SectionHeading(tr("Clubs"))
                        }
                    }

                    Section {
                        if u.tier == .adult || model.roles?.roles.contains("player") == true {
                            NavigationLink { SubbingView() } label: { Label(tr("Subbing"), systemImage: "arrow.triangle.swap") }
                                .listRowBackground(Theme.card)
                        }
                        if let pid = u.playerId ?? model.roles?.selfPlayerId {
                            NavigationLink { PlayerProfileView(playerId: pid) } label: { Label(tr("My player profile"), systemImage: "person.text.rectangle") }
                                .listRowBackground(Theme.card)
                        }
                        NavigationLink { PaymentsView().paper() } label: { Label(tr("Payments"), systemImage: "dollarsign.circle") }
                            .listRowBackground(Theme.card)
                        NavigationLink { ProfileView(userId: u.id) } label: { Label(tr("My highlights"), systemImage: "film") }
                            .listRowBackground(Theme.card)
                        NavigationLink { RefsView() } label: { Label(tr("Refereeing"), systemImage: "figure.run") }
                            .listRowBackground(Theme.card)
                        NavigationLink { OrgsView() } label: { Label(tr("Leagues and organizations"), systemImage: "trophy") }
                            .listRowBackground(Theme.card)
                        if canImport {
                            NavigationLink { ImportsView() } label: { Label(tr("Bring your data"), systemImage: "square.and.arrow.up.on.square") }
                                .listRowBackground(Theme.card)
                        }
                    }

                    Section {
                        NavigationLink { CalendarSyncView().paper() } label: { Label(tr("Calendar sync"), systemImage: "calendar.badge.plus") }
                            .listRowBackground(Theme.card)
                        // Opens a sheet, so it's a button drawn like the navigation rows around it.
                        Button { showRoles = true } label: {
                            HStack {
                                Label {
                                    Text(tr("What you do here")).foregroundStyle(.primary)
                                } icon: {
                                    Image(systemName: "person.text.rectangle").foregroundStyle(Color.accentColor)
                                }
                                Spacer()
                                Text(model.roles?.roles.map(trv).joined(separator: ", ") ?? "").font(.barlow(.caption)).foregroundStyle(.secondary)
                                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .listRowBackground(Theme.card)
                        NavigationLink { SettingsView() } label: { Label(tr("Settings"), systemImage: "gearshape") }
                            .listRowBackground(Theme.card)
                    }
                    ErrorBanner(message: error).listRowBackground(Color.clear)
                }
            }
            .sheet(isPresented: $showRoles, onDismiss: { Task { await model.refreshRoles() } }) { WelcomeView() }
            .listSectionSpacing(20)
            .paper()
            .navigationTitle(tr("Me"))
            .navigationDestination(for: TeamRoute.self) { TeamDetailView(teamId: $0.id).paper() }
            .navigationDestination(for: EventRoute.self) { EventDetailView(eventId: $0.id).paper() }
            .navigationDestination(for: Player.self) { PlayerDetailView(playerId: $0.id).paper() }
            .refreshable { try? await model.refreshMe() }
            .sheet(isPresented: $showNotifications) { NotificationsView() }
            .sheet(isPresented: $showNeeds) { NeedsSheet() }
            .task {
                await model.refreshNeeds()
                if let r: ImportsResponse = try? await model.api.get("/imports") { canImport = !r.scopes.isEmpty }
            }
            .sheet(isPresented: $creating) { CreateTeamView() }
            .sheet(isPresented: $addingPlayer) { AddPlayerView() }
            .sheet(item: Binding(get: { joining.map(IdentifiedString.init) }, set: { joining = $0?.value })) { c in
                JoinTeamView(code: c.value) { code = "" }
            }
            .alert(tr("Join a team"), isPresented: $askingCode) {
                TextField(tr("Code, e.g. K7Q-4MZ"), text: $code)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                Button(tr("Cancel"), role: .cancel) { code = "" }
                Button(tr("Next")) {
                    let c = code.trimmingCharacters(in: .whitespaces).uppercased()
                    if !c.isEmpty { joining = c }
                }
            } message: {
                Text(tr("Coaches share a code for each team. Each parent or guardian joins with their own login."))
            }
        }
    }
}

/// Your initials, name, email and household.
private struct ProfileHeader: View {
    let user: User
    let household: String?
    private var initials: String {
        user.name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined()
    }
    var body: some View {
        HStack(spacing: 14) {
            Text(initials)
                .font(Theme.display(22, relativeTo: .title2))
                .foregroundStyle(Theme.onFill)
                .frame(width: 54, height: 54)
                .background(Theme.pitch, in: .circle)
            VStack(alignment: .leading, spacing: 2) {
                Text(user.name).font(Theme.display(24, relativeTo: .title2))
                Text(user.email).font(.barlow(.subheadline)).foregroundStyle(.secondary).lineLimit(1)
                if let household { Kicker(household, color: Theme.pitch, size: 12).padding(.top, 2) }
            }
        }
        .padding(.vertical, 6)
    }
}

/// A tappable row with an icon in the programme style.
struct ActionRow: View {
    let title: String
    let symbol: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Label(title, systemImage: symbol).font(.barlow(.body, .medium))
        }
        .foregroundStyle(Theme.pitch)
        .listRowBackground(Theme.card)
    }
}

struct CountPill: View {
    let n: Int
    var color: Color = Theme.cone
    var body: some View {
        Text("\(n)").font(.barlow(.caption, .bold)).foregroundStyle(Theme.onFill)
            .padding(.horizontal, 7).padding(.vertical, 2).background(color, in: .capsule)
    }
}
