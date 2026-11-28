import SwiftUI

/// Everything about you in one place: your teams, your family, your clubs and settings.
struct MeView: View {
    @Environment(AppModel.self) private var model
    private var divider: some View { Rectangle().fill(Theme.line).frame(height: 1) }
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
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if let u = model.user {
                        PageHeader(tr("Me"), kicker: model.household.map { familyName($0.name) })

                        VStack(spacing: 0) {
                            ProfileHeader(user: u)
                                .padding(16)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background { KitStripes() }
                            divider
                            if u.emailVerified == false {
                                Button {
                                    Task {
                                        do { try await model.resendVerification(); verificationSent = true } catch { self.error = error.userMessage }
                                    }
                                } label: {
                                    MenuRow(symbol: "envelope.badge", title: verificationSent ? tr("Sent: check your inbox") : tr("Email not confirmed · Resend"), tint: Theme.maybe)
                                }
                                .buttonStyle(RowButtonStyle())
                                .disabled(verificationSent)
                                divider
                            }
                            Button { showNotifications = true } label: {
                                MenuRow(symbol: "bell", title: tr("Notifications"), badge: model.unreadNotifications)
                            }
                            .buttonStyle(RowButtonStyle())
                            divider
                            Button { showNeeds = true } label: {
                                MenuRow(symbol: "exclamationmark.circle", title: tr("Needs you"), detail: model.needs.isEmpty ? tr("All caught up") : nil, badge: model.needs.count, tint: Theme.accentText)
                            }
                            .buttonStyle(RowButtonStyle())
                        }
                        .card()

                        VStack(alignment: .leading, spacing: 10) {
                            SectionLabel(tr("Your teams"), count: model.teams.count)
                            if model.teams.isEmpty {
                                Text(u.isKidLogin ? tr("Not on a team yet. Your parent or guardian adds you to teams.") : tr("Not on a team yet. Enter the code your coach sent, or find a team near you."))
                                    .font(.barlow(.callout)).foregroundStyle(Theme.muted)
                                    .padding(16).frame(maxWidth: .infinity, alignment: .leading)
                                    .card()
                            } else {
                                CardStack {
                                    ForEach(model.teams) { t in
                                        NavigationLink(value: TeamRoute(id: t.id)) {
                                            HStack { TeamRow(team: t, players: model.household?.players ?? []); Chevron() }
                                                .padding(.horizontal, 16).padding(.vertical, 12)
                                        }
                                        .buttonStyle(RowButtonStyle())
                                    }
                                }
                            }
                            // Kids' own logins: joining teams, money, subbing and leagues are for their parents.
                            if !u.isKidLogin {
                                Button { askingCode = true } label: {
                                    Label(tr("Join with an invite code"), systemImage: "plus")
                                        .font(Theme.display(18)).tracking(1.6).textCase(.uppercase)
                                        .foregroundStyle(Theme.accentText)
                                        .frame(maxWidth: .infinity).padding(.vertical, 16)
                                        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.muted.opacity(0.5), style: StrokeStyle(lineWidth: 1.5, dash: [4, 4])))
                                        .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .padding(.top, 6)
                                HStack(spacing: 10) {
                                    NavigationLink { DiscoverView() } label: { Label(tr("Find a team"), systemImage: "magnifyingglass") }
                                        .buttonStyle(BlockButtonStyle(kind: .secondary))
                                    if u.tier == .adult {
                                        Button { creating = true } label: { Label(tr("Start a team"), systemImage: "plus") }
                                            .buttonStyle(BlockButtonStyle(kind: .secondary))
                                    }
                                }
                            }
                        }

                        if let h = model.household {
                            VStack(alignment: .leading, spacing: 10) {
                                SectionLabel(familyName(h.name))
                                CardStack {
                                    ForEach(h.players) { p in
                                        NavigationLink(value: p) { HStack { PlayerRow(player: p); Spacer(minLength: 0); Chevron() }.padding(.horizontal, 16).padding(.vertical, 10) }
                                            .buttonStyle(RowButtonStyle())
                                    }
                                    if u.isGuardian {
                                        Button { addingPlayer = true } label: { MenuRow(symbol: "person.badge.plus", title: tr("Add a player"), tint: Theme.accentText) }
                                            .buttonStyle(RowButtonStyle())
                                    }
                                    NavigationLink { GuardiansView() } label: { MenuRow(symbol: "person.2", title: tr("Parents & guardians"), detail: "\(h.guardians.count)") }
                                        .buttonStyle(RowButtonStyle())
                                }
                            }
                        }

                        if !model.clubs.isEmpty {
                            VStack(alignment: .leading, spacing: 10) {
                                SectionLabel(tr("Clubs"))
                                CardStack {
                                    // Club pages (teams, roles, payouts) are on the web for now: tap to open it there.
                                    ForEach(model.clubs) { c in
                                        Link(destination: model.webURL("club/\(c.id)")) {
                                        HStack(spacing: 14) {
                                            IconTile(symbol: "building.2", size: 40)
                                            VStack(alignment: .leading, spacing: 2) {
                                                Text(c.name).font(.barlow(.body, .semibold)).foregroundStyle(Theme.rule)
                                                Text(c.roles.map { tr($0.capitalized) }.joined(separator: ", ")).font(.barlow(.subheadline)).foregroundStyle(Theme.muted)
                                            }
                                            Spacer(minLength: 0)
                                            Text(tr("Manage on the web")).font(.barlow(.caption)).foregroundStyle(Theme.muted)
                                            Image(systemName: "arrow.up.right").font(.caption).foregroundStyle(Theme.muted)
                                        }
                                        .padding(.horizontal, 16).padding(.vertical, 12)
                                        }
                                    }
                                }
                            }
                        }

                        CardStack {
                            if !u.isKidLogin && (u.tier == .adult || model.roles?.roles.contains("player") == true) {
                                NavigationLink { SubbingView() } label: { MenuRow(symbol: "arrow.triangle.swap", title: tr("Subbing")) }
                            }
                            if let pid = u.playerId ?? model.roles?.selfPlayerId {
                                NavigationLink { PlayerProfileView(playerId: pid) } label: { MenuRow(symbol: "person.text.rectangle", title: tr("My player profile")) }
                            }
                            if !u.isKidLogin {
                                NavigationLink { PaymentsView().paper() } label: { MenuRow(symbol: "dollarsign.circle", title: tr("Payments")) }
                                NavigationLink { TicketsView().paper() } label: { MenuRow(symbol: "ticket", title: tr("Tickets")) }
                                if !(model.roles?.orgs ?? []).isEmpty {
                                    NavigationLink { ScanEventsView().paper() } label: { MenuRow(symbol: "qrcode.viewfinder", title: tr("Scan tickets")) }
                                }
                            }
                            NavigationLink { ProfileView(userId: u.id) } label: { MenuRow(symbol: "film", title: tr("My highlights")) }
                            NavigationLink { RefsView() } label: { MenuRow(symbol: "figure.run", title: tr("Refereeing")) }
                            if !u.isKidLogin {
                                NavigationLink { OrgsView() } label: { MenuRow(symbol: "trophy", title: tr("Leagues and organizations")) }
                            }
                            if canImport {
                                NavigationLink { ImportsView() } label: { MenuRow(symbol: "square.and.arrow.up.on.square", title: tr("Bring your data")) }
                            }
                        }
                        .buttonStyle(RowButtonStyle())

                        CardStack {
                            NavigationLink { CalendarSyncView().paper() } label: { MenuRow(symbol: "calendar.badge.plus", title: tr("Calendar sync")) }
                            // Opens a sheet, so it's a button drawn like the navigation rows around it.
                            Button { showRoles = true } label: {
                                MenuRow(symbol: "person.text.rectangle", title: tr("What you do here"), detail: model.roles?.roles.map(trv).joined(separator: ", "))
                            }
                            NavigationLink { SettingsView() } label: { MenuRow(symbol: "gearshape", title: tr("Settings")) }
                        }
                        .buttonStyle(RowButtonStyle())

                        ErrorBanner(message: error)
                    }
                }
                .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 24)
            }
            .toolbar(.hidden, for: .navigationBar)
            .sheet(isPresented: $showRoles, onDismiss: { Task { await model.refreshRoles() } }) { WelcomeView() }
            .paper()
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

/// Your initials on a blue tile, your name and email.
private struct ProfileHeader: View {
    let user: User
    private var initials: String {
        user.name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
    }
    var body: some View {
        HStack(spacing: 14) {
            Text(initials)
                .font(Theme.heavy(26, relativeTo: .title2))
                .foregroundStyle(.white)
                .frame(width: 56, height: 56)
                .background(Theme.accent, in: .rect(cornerRadius: 14))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(user.name).font(.barlow(.title3, .semibold)).foregroundStyle(Theme.rule)
                Text(user.email).font(.barlow(.subheadline)).foregroundStyle(Theme.muted).lineLimit(1)
            }
        }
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
