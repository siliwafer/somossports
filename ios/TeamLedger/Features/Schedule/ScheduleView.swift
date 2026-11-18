import SwiftUI

enum ScheduleFilter: Hashable {
    case all, player(String), team(String), mine
}

struct ScheduleView: View {
    @Environment(AppModel.self) private var model
    @State private var events: [TeamEvent] = []
    @State private var mineIds: Set<String> = []
    @State private var filter: ScheduleFilter = .all
    @State private var error: String?
    @State private var loaded = false
    @State private var showNewEvent = false
    @State private var showNotifications = false
    @State private var path = NavigationPath()

    private var staffTeams: [TeamSummary] { model.teams.filter { $0.access == "staff" } }

    private var filtered: [TeamEvent] {
        events.filter { e in
            switch filter {
            case .all: true
            case .player(let id): e.players.contains { $0.id == id }
            case .team(let id): e.teamId == id
            case .mine: mineIds.contains(e.id)
            }
        }
    }

    private var days: [(Date, [TeamEvent])] {
        let groups = Dictionary(grouping: filtered) { Calendar.current.startOfDay(for: $0.startsAt) }
        return groups.keys.sorted().map { ($0, groups[$0]!.sorted { $0.startsAt < $1.startsAt }) }
    }

    private var needsReply: Int {
        events.filter { !$0.isCancelled && $0.players.contains { $0.canRsvp && $0.rsvp == nil } }.count
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    filterBar
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                    if needsReply > 0 {
                        Label("\(needsReply) event\(needsReply == 1 ? "" : "s") need\(needsReply == 1 ? "s" : "") an RSVP", systemImage: "hand.raised.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.orange)
                            .listRowBackground(Color.clear)
                    }
                    ErrorBanner(message: error).listRowBackground(Color.clear)
                }
                ForEach(days, id: \.0) { day, items in
                    Section(day.formatted(.dateTime.weekday(.wide).month().day())) {
                        ForEach(items) { e in
                            NavigationLink(value: EventRoute(id: e.id)) {
                                EventRow(event: e) { updated in
                                    if let i = events.firstIndex(where: { $0.id == updated.id }) { events[i] = updated }
                                }
                            }
                        }
                    }
                }
            }
            .overlay {
                if loaded && events.isEmpty {
                    ContentUnavailableView {
                        Label("Nothing scheduled yet", systemImage: "calendar")
                    } description: {
                        Text(model.household?.players.isEmpty ?? true
                             ? "Add your kids on the Family tab, then join their teams with the coach's invite code."
                             : "Join a team with an invite code on the Teams tab.")
                    }
                }
            }
            .navigationTitle(model.household.map { $0.name.replacingOccurrences(of: " family", with: "") } ?? "Schedule")
            .navigationDestination(for: EventRoute.self) { EventDetailView(eventId: $0.id) }
            .onChange(of: model.pendingEventId, initial: true) { _, id in
                guard let id else { return }
                model.pendingEventId = nil
                path = NavigationPath([EventRoute(id: id)])
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showNotifications = true } label: {
                        Image(systemName: model.unreadNotifications > 0 ? "bell.badge" : "bell")
                    }
                }
                if !staffTeams.isEmpty {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("New event", systemImage: "plus") { showNewEvent = true }
                    }
                }
            }
            .refreshable { await load(sync: true) }
            .task { await load() }
            .sheet(isPresented: $showNewEvent, onDismiss: { Task { await load() } }) {
                EventFormView(teams: model.teams.filter(\.canManage), existing: nil)
            }
            .sheet(isPresented: $showNotifications) { NotificationsView() }
        }
    }

    private var filterBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                chip("Everyone", selected: filter == .all) { filter = .all }
                ForEach(model.household?.players ?? []) { p in
                    chip(p.firstName, color: p.color, selected: filter == .player(p.id)) { filter = .player(p.id) }
                }
                ForEach(staffTeams) { t in
                    chip(t.name, color: t.color, selected: filter == .team(t.id)) { filter = .team(t.id) }
                }
                chip("My days", symbol: "car.fill", selected: filter == .mine) { filter = .mine }
            }
            .padding(.vertical, 4)
        }
    }

    private func chip(_ title: String, color: String? = nil, symbol: String? = nil, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let color { KidDot(hex: color) }
                if let symbol { Image(systemName: symbol) }
                Text(title)
            }
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
        }
        .buttonStyle(.glass)
        .tint(selected ? .accentColor : nil)
        .overlay(Capsule().strokeBorder(selected ? Color.accentColor : .clear, lineWidth: 1.5))
    }

    private func load(sync: Bool = false) async {
        do {
            let from = ISO8601.withFraction.string(from: .now.addingTimeInterval(-6 * 3600))
            let to = ISO8601.withFraction.string(from: .now.addingTimeInterval(90 * 86400))
            async let all: [TeamEvent] = model.api.get("/events?scope=all&from=\(from)&to=\(to)")
            async let mine: [TeamEvent] = model.api.get("/events?scope=mine&from=\(from)&to=\(to)")
            events = try await all
            mineIds = Set(try await mine.map(\.id))
            error = nil
            if sync {
                try? await model.refreshMe()
                await InstantSync.shared.sync(using: model.api)
            }
        } catch {
            self.error = error.localizedDescription
        }
        loaded = true
    }
}

struct EventRow: View {
    @Environment(AppModel.self) private var model
    let event: TeamEvent
    var onChange: (TeamEvent) -> Void = { _ in }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            RoundedRectangle(cornerRadius: 2)
                .fill(LinearGradient(colors: event.players.isEmpty ? [Color(hex: event.teamColor)] : event.players.map { Color(hex: $0.color) }, startPoint: .top, endPoint: .bottom))
                .frame(width: 4)
            VStack(alignment: .leading, spacing: 2) {
                Text(event.startsAt, format: .dateTime.hour().minute()).font(.subheadline.bold())
                if let arrive = event.arriveAt {
                    Text("arrive \(arrive.formatted(date: .omitted, time: .shortened))").font(.caption2).foregroundStyle(.secondary)
                }
            }
            .frame(width: 70, alignment: .leading)
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: event.type.symbol).foregroundStyle(.secondary).font(.caption)
                    Text(event.displayTitle.replacingOccurrences(of: "CANCELLED: ", with: ""))
                        .font(.subheadline.weight(.semibold))
                        .strikethrough(event.isCancelled)
                        .foregroundStyle(event.isCancelled ? .secondary : .primary)
                }
                Text(event.locationName ?? event.address ?? "Location TBD")
                    .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                HStack(spacing: 6) {
                    if event.isCancelled { badge("Cancelled", .red) }
                    if !event.conflicts.isEmpty { badge("Overlaps \(event.conflicts.count)", .orange, symbol: "exclamationmark.triangle.fill") }
                    if !event.drivers.isEmpty { badge(event.drivers.joined(separator: ", "), .secondary, symbol: "car.fill") }
                }
                if !event.isCancelled {
                    ForEach(event.players) { p in
                        RsvpMenu(eventId: event.id, player: p) { status in
                            var copy = event
                            if let i = copy.players.firstIndex(where: { $0.id == p.id }) { copy.players[i].rsvp = status }
                            onChange(copy)
                        }
                    }
                }
            }
        }
        .padding(.vertical, 4)
    }

    private func badge(_ text: String, _ color: Color, symbol: String? = nil) -> some View {
        Label {
            Text(text).lineLimit(1)
        } icon: {
            if let symbol { Image(systemName: symbol) }
        }
        .font(.caption2.weight(.semibold))
        .foregroundStyle(color)
        .padding(.horizontal, 6).padding(.vertical, 2)
        .background(color.opacity(0.12), in: .capsule)
    }
}

/// Compact RSVP control: shows the kid and their answer; tap to change.
struct RsvpMenu: View {
    @Environment(AppModel.self) private var model
    let eventId: String
    let player: EventPlayer
    var onChange: (RsvpStatus) -> Void = { _ in }

    var body: some View {
        if player.canRsvp {
            Menu {
                ForEach(RsvpStatus.allCases, id: \.self) { s in
                    Button(s.label) { set(s) }
                }
            } label: {
                label
            }
            .menuStyle(.button)
            .buttonStyle(.borderless)
        } else {
            label
        }
    }

    private var label: some View {
        HStack(spacing: 6) {
            KidDot(hex: player.color, size: 8)
            Text(player.firstName).font(.caption.weight(.semibold))
            Text(player.rsvp?.label ?? "RSVP")
                .font(.caption.weight(.semibold))
                .foregroundStyle(player.rsvp?.color ?? .accentColor)
            if player.canRsvp { Image(systemName: "chevron.up.chevron.down").font(.caption2).foregroundStyle(.secondary) }
        }
    }

    private func set(_ s: RsvpStatus) {
        onChange(s)
        Task {
            let _: EventDetail? = try? await model.api.send("PUT", "/events/\(eventId)/rsvps/\(player.id)", body: ["status": s.rawValue])
        }
    }
}
