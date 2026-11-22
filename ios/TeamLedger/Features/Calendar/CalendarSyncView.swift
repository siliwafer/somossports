import SwiftUI

/// One-tap calendar subscriptions (webcal://) plus the Instant sync toggle.
struct CalendarSyncView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var feeds: [CalendarFeed] = []
    @State private var error: String?
    private let sync = InstantSync.shared

    private struct Option: Identifiable {
        let scope: FeedScope
        let scopeId: String?
        let label: String
        let color: String?
        var id: String { scope.rawValue + (scopeId ?? "") }
    }

    private var options: [Option] {
        var out: [Option] = []
        if let players = model.household?.players, !players.isEmpty {
            out.append(Option(scope: .household, scopeId: nil, label: tr("Whole family"), color: nil))
            out += players.map { Option(scope: .player, scopeId: $0.id, label: $0.firstName, color: $0.color) }
        }
        out += model.teams.map { Option(scope: .team, scopeId: $0.id, label: $0.name, color: $0.color) }
        out.append(Option(scope: .mine, scopeId: nil, label: tr("My days"), color: nil))
        return out
    }

    var body: some View {
        Form {
            Section {
                Toggle(isOn: Binding(get: { sync.isEnabled }, set: { on in
                    Task {
                        if on { await sync.enable(using: model.api) } else { sync.disable() }
                    }
                })) {
                    Label(tr("Instant sync"), systemImage: "bolt.fill")
                }
                if sync.isEnabled {
                    Picker(tr("What to sync"), selection: Binding(
                        get: { options.first { $0.scope == sync.scope && $0.scopeId == sync.scopeId }?.id ?? "household" },
                        set: { id in
                            if let o = options.first(where: { $0.id == id }) {
                                sync.scope = o.scope
                                sync.scopeId = o.scopeId
                                Task { await sync.sync(using: model.api) }
                            }
                        }
                    )) {
                        ForEach(options) { Text($0.label).tag($0.id) }
                    }
                    HStack {
                        if sync.isSyncing { ProgressView().padding(.trailing, 4) }
                        Text(sync.lastSync.map { tr("Last synced {0}", $0.formatted(.relative(presentation: .named).locale(L10n.locale))) } ?? tr("Not synced yet"))
                            .font(.barlow(.footnote)).foregroundStyle(.secondary)
                        Spacer()
                        Button(tr("Sync now")) { Task { await sync.sync(using: model.api) } }.font(.barlow(.footnote, .bold))
                    }
                }
                if let e = sync.lastError { ErrorBanner(message: e) }
            } footer: {
                Text(tr("Writes games and practices straight into a “TeamLedger” calendar on this iPhone, so changes appear in seconds instead of hours. Turning it off removes that calendar."))
            }

            Section {
                ForEach(feeds) { f in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(f.name).font(.barlow(.headline))
                        Text(f.lastFetchedAt.map { tr("Checked by a calendar app {0}", $0.formatted(.relative(presentation: .named).locale(L10n.locale))) } ?? tr("Not subscribed anywhere yet"))
                            .font(.barlow(.caption)).foregroundStyle(.secondary)
                        HStack {
                            Button(tr("Apple Calendar")) { if let u = URL(string: f.webcalUrl) { openURL(u) } }
                                .buttonStyle(.glassProminent)
                            Button(tr("Google")) { if let u = URL(string: f.googleUrl) { openURL(u) } }
                                .buttonStyle(.glass)
                            Button(tr("Outlook")) { if let u = URL(string: f.outlookUrl) { openURL(u) } }
                                .buttonStyle(.glass)
                        }
                        .font(.barlow(.footnote, .bold))
                    }
                    .swipeActions {
                        Button(tr("Delete"), role: .destructive) { Task { await run { try await model.api.send("DELETE", "/calendar/feeds/\(f.id)") } } }
                        Button(tr("New link")) { Task { await run { try await model.api.send("POST", "/calendar/feeds/\(f.id)/rotate") } } }
                    }
                    .contextMenu {
                        ShareLink(item: f.httpsUrl) { Label(tr("Share link"), systemImage: "square.and.arrow.up") }
                        Button(tr("Copy link"), systemImage: "doc.on.doc") { UIPasteboard.general.string = f.httpsUrl }
                    }
                }
                Menu(tr("Add a calendar"), systemImage: "plus") {
                    ForEach(options.filter { o in !feeds.contains { $0.scope == o.scope && $0.scopeId == o.scopeId } }) { o in
                        Button(o.label) {
                            Task {
                                await run {
                                    try await model.api.send("POST", "/calendar/feeds", body: ["scope": JSONValue.string(o.scope.rawValue), "scopeId": .opt(o.scopeId)])
                                }
                            }
                        }
                    }
                }
            } header: {
                Text(tr("Subscribed calendars"))
            } footer: {
                Text(tr("Subscribe once: new teams, seasons, time changes and cancellations show up on their own. Each link is private to you. Swipe to make a new link if one was shared by mistake."))
            }
            ErrorBanner(message: error)
        }
        .navigationTitle(tr("Calendar sync"))
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do { feeds = try await model.api.get("/calendar/feeds") } catch { self.error = error.localizedDescription }
    }

    private func run(_ op: () async throws -> Void) async {
        do {
            try await op()
            await load()
        } catch { self.error = error.localizedDescription }
    }
}
