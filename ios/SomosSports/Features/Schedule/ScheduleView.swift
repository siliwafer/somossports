import SwiftUI

enum ScheduleFilter: Hashable {
    case all, player(String), team(String), mine
}

/// Where the game is: home, away, or far enough to travel for (a trip, or over three hours' drive).
enum WhereFilter: String, CaseIterable { case any, home, away, travel
    var label: String { self == .any ? tr("All") : tr(rawValue.capitalized) }
}

struct ScheduleView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        if model.orgMode.isEmpty {
            PersonalSchedule()
        } else {
            NavigationStack {
                OrgScheduleView(orgId: model.orgMode)
                    .paper()
                    .toolbar { ToolbarItem(placement: .topBarTrailing) { OrgModeMenu() } }
            }
        }
    }
}

private struct PersonalSchedule: View {
    @Environment(AppModel.self) private var model
    @State private var events: [TeamEvent] = []
    @State private var mineIds: Set<String> = []
    @State private var filter: ScheduleFilter = .all
    @State private var place: WhereFilter = .any
    @State private var error: String?
    @State private var loaded = false
    @State private var showNewEvent = false
    @State private var showNotifications = false
    @State private var path = NavigationPath()

    private var staffTeams: [TeamSummary] { model.teams.filter { $0.access == "staff" } }

    private var filtered: [TeamEvent] {
        events.filter { e in
            switch place {
            case .home: if e.homeAway != "home" { return false }
            case .away: if e.homeAway != "away" && e.travel != true { return false }
            case .travel: if e.travel != true { return false }
            case .any: break
            }
            return switch filter {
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
                // In the header, not in rows: iOS clips rows to the section's rounded card,
                // which cut off the tally's and the chips' edges.
                Section {
                    if error != nil { ErrorBanner(message: error).listRowBackground(Color.clear) }
                } header: {
                    VStack(alignment: .leading, spacing: 8) {
                        PageHeader(tr("Schedule"), kicker: model.household.map { familyName($0.name.hasSuffix(" family") ? $0.name : "\($0.name) family") }) {
                            HeaderButton(symbol: "magnifyingglass", label: tr("Search the schedule")) { path.append(ScheduleSearchRoute()) }
                            HeaderButton(symbol: "bell", label: tr("Notifications"), badge: model.unreadNotifications) { showNotifications = true }
                            // Coaches and managers, and club directors and schedulers.
                            if model.teams.contains(where: \.canManage) {
                                HeaderButton(symbol: "plus", label: tr("New event"), filled: true) { showNewEvent = true }
                            }
                        }
                        .padding(.bottom, 8)
                        if loaded && !events.isEmpty { tally }
                        filterBar
                    }
                    .textCase(nil)
                    .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 4, trailing: 0))
                }
                .listRowSeparator(.hidden)
                ForEach(days, id: \.0) { day, items in
                    Section {
                        ForEach(items) { e in
                            NavigationLink(value: EventRoute(id: e.id)) {
                                EventRow(event: e) { updated in
                                    if let i = events.firstIndex(where: { $0.id == updated.id }) { events[i] = updated }
                                }
                            }
                            .listRowBackground(Theme.card)
                        }
                    } header: {
                        DayHeader(day: day)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.paper)
            .overlay {
                if loaded && events.isEmpty {
                    ContentUnavailableView {
                        Label(tr("Nothing scheduled yet"), systemImage: "calendar")
                    } description: {
                        Text(model.household?.players.isEmpty ?? true
                             ? tr("Add your kids on the Me tab, then join a team with the coach's invite code or find one near you.")
                             : tr("On the Me tab, join a team with an invite code or find one near you."))
                    }
                }
            }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: EventRoute.self) { EventDetailView(eventId: $0.id).paper() }
            .navigationDestination(for: ScheduleSearchRoute.self) { _ in ScheduleSearchView() }
            .onChange(of: model.pendingEventId, initial: true) { _, id in
                guard let id else { return }
                model.pendingEventId = nil
                path = NavigationPath([EventRoute(id: id)])
            }
            .refreshable { await load(sync: true) }
            .task { await load() }
            .sheet(isPresented: $showNewEvent, onDismiss: { Task { await load() } }) {
                EventFormView(teams: model.teams.filter(\.canManage), existing: nil)
            }
            .sheet(isPresented: $showNotifications) { NotificationsView() }
        }
    }

    /// Three-box scoreboard: upcoming, needing a reply, overlaps.
    private var tally: some View {
        let overlaps = Int((Double(filtered.filter { !$0.conflicts.isEmpty }.count) / 2).rounded(.up))
        return HStack(spacing: 0) {
            tallyBox(filtered.count, tr("Upcoming"), hot: false)
            Rectangle().fill(Theme.line).frame(width: 1)
            tallyBox(needsReply, tr("Needs a reply"), hot: needsReply > 0)
            Rectangle().fill(Theme.line).frame(width: 1)
            tallyBox(overlaps, overlaps == 1 ? tr("Overlap") : tr("Overlaps"), hot: overlaps > 0)
        }
        .fixedSize(horizontal: false, vertical: true)
        .card()
        .padding(.top, 4)
    }

    private func tallyBox(_ n: Int, _ label: String, hot: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("\(n)").font(Theme.heavy(32, relativeTo: .title)).foregroundStyle(hot ? Theme.accentText : Theme.rule).monospacedDigit()
            Kicker(label, size: 13)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12).padding(.vertical, 9)
    }

    private var filterBar: some View {
        VStack(alignment: .leading, spacing: 4) { whoBar; whereBar }
    }

    private var whoBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                chip(tr("Everyone"), selected: filter == .all) { filter = .all }
                ForEach(model.household?.players ?? []) { p in
                    chip(p.firstName, color: p.color, selected: filter == .player(p.id)) { filter = .player(p.id) }
                }
                ForEach(staffTeams) { t in
                    chip(t.name, color: t.color, selected: filter == .team(t.id)) { filter = .team(t.id) }
                }
                chip(tr("My days"), symbol: "car.fill", selected: filter == .mine) { filter = .mine }
            }
            .padding(.vertical, 4)
            .padding(.horizontal, 2)
        }
        .scrollClipDisabled()
    }

    private var whereBar: some View {
            VStack(alignment: .leading, spacing: 4) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(WhereFilter.allCases, id: \.self) { w in
                            chip(w.label, selected: place == w) { place = w }
                        }
                    }
                    .padding(.vertical, 2)
                    .padding(.horizontal, 2)
                }
                .scrollClipDisabled()
                if place == .travel && model.roles?.homeAddress == nil && !events.contains(where: { $0.driveMinutes != nil }) {
                    Text(tr("Add your home address in Settings to spot games over 3 hours away."))
                        .font(.barlow(.caption)).foregroundStyle(.secondary)
                }
            }
    }

    private func chip(_ title: String, color: String? = nil, symbol: String? = nil, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let color { KidDot(hex: color) }
                if let symbol { Image(systemName: symbol).font(.barlow(.caption)) }
                Text(title.uppercased()).font(Theme.display(16)).tracking(0.8)
            }
            .padding(.horizontal, 13)
            .padding(.vertical, 7)
            .foregroundStyle(selected ? Theme.paper : .primary)
            .background(selected ? Theme.rule : Theme.card, in: .capsule)
            .overlay(Capsule().strokeBorder(selected ? Theme.rule : Theme.line, lineWidth: 1.5))
        }
        .buttonStyle(.plain)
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
            self.error = error.userMessage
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
            // Kid colours as solid bands down the edge, then the kick-off time, scoreboard style.
            VStack(spacing: 0) {
                ForEach(Array((event.players.isEmpty ? [event.teamColor] : event.players.map(\.color)).enumerated()), id: \.offset) { _, c in
                    Rectangle().fill(Color(hex: c))
                }
            }
            .frame(width: 5)
            .clipShape(.rect(cornerRadius: 1))
            VStack(alignment: .leading, spacing: 1) {
                Text(clock).font(Theme.display(26, relativeTo: .title2)).monospacedDigit()
                    .strikethrough(event.isCancelled)
                    .foregroundStyle(event.isCancelled ? .secondary : .primary)
                if !period.isEmpty { Kicker(period, size: 13) }
                if let arrive = event.arriveAt {
                    Text(tr("Arrive {0}", arrive.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))).font(.barlow(.caption2)).foregroundStyle(.tertiary).padding(.top, 4)
                }
            }
            .frame(width: 68, alignment: .leading)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Kicker(event.type.label(for: event.sport), color: event.type == .game || event.type == .tournament ? Theme.cone : .secondary, size: 13)
                        .fixedSize()
                    if event.homeAway == "home" || event.homeAway == "away" { Kicker(event.homeAway!, size: 12).fixedSize() }
                    if event.isCancelled { badge(tr("Cancelled"), Theme.out) }
                }
                if event.travel == true || !event.conflicts.isEmpty {
                    HStack(spacing: 6) {
                        if event.travel == true { badge(event.tripId != nil ? tr("Trip posted") : tr("Travel"), Theme.cone, symbol: "airplane") }
                        if !event.conflicts.isEmpty { badge(tr("Overlaps {0}", event.conflicts.count), Theme.maybe, symbol: "exclamationmark.triangle.fill") }
                    }
                }
                Text(event.displayTitle.replacingOccurrences(of: tr("CANCELLED") + ": ", with: ""))
                    .font(.barlow(.subheadline, .semibold))
                    .strikethrough(event.isCancelled)
                    .foregroundStyle(event.isCancelled ? .secondary : .primary)
                Text(event.locationName ?? event.address ?? tr("Location TBD"))
                    .font(.barlow(.caption)).foregroundStyle(.secondary).lineLimit(1)
                if !event.drivers.isEmpty {
                    HStack(spacing: 5) {
                        Image(systemName: "car.fill").font(.system(size: 10))
                        Text(tr("{0} driving", event.drivers.joined(separator: ", "))).lineLimit(1)
                    }
                    .font(.barlow(.caption)).foregroundStyle(.secondary)
                }
                if !event.isCancelled && !event.hasStarted {
                    ForEach(event.players) { p in
                        RsvpMenu(eventId: event.id, player: p) { status in
                            var copy = event
                            if let i = copy.players.firstIndex(where: { $0.id == p.id }) { copy.players[i].rsvp = status }
                            onChange(copy)
                        }
                    }
                    .padding(.top, 2)
                }
            }
        }
        .padding(.vertical, 6)
    }

    /// "10:00" and "AM" apart, so the time can be big and the period small.
    private var timeParts: (String, String) {
        let full = event.startsAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale))
        let parts = full.split(whereSeparator: { $0 == " " || $0 == "\u{202F}" || $0 == "\u{00A0}" })
        if parts.count > 1, let last = parts.last, !last.contains(where: \.isNumber) {
            return (parts.dropLast().joined(separator: " "), String(last))
        }
        return (full, "")
    }
    private var clock: String { timeParts.0 }
    private var period: String { timeParts.1 }

    private func badge(_ text: String, _ color: Color, symbol: String? = nil) -> some View {
        HStack(spacing: 3) {
            if let symbol { Image(systemName: symbol).font(.system(size: 10, weight: .bold)) }
            Text(text).lineLimit(1)
        }
        .font(Theme.display(13)).tracking(0.6)
        .textCase(.uppercase)
        .foregroundStyle(color)
        .padding(.horizontal, 5).padding(.vertical, 2)
        .background(color.opacity(0.14), in: .rect(cornerRadius: 3))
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
            Text(player.firstName).font(.barlow(.caption, .semibold))
            Text((player.rsvp?.label ?? tr("Reply")).uppercased())
                .font(Theme.display(14)).tracking(0.8)
                .foregroundStyle(player.rsvp == nil ? Theme.cone : Theme.onFill)
                .padding(.horizontal, 6).padding(.vertical, 2)
                .background(player.rsvp?.color ?? Color.clear, in: .rect(cornerRadius: 3))
                .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(player.rsvp == nil ? Theme.cone : .clear, lineWidth: 1.2))
            if player.canRsvp { Image(systemName: "chevron.up.chevron.down").font(.barlow(.caption2)).foregroundStyle(.secondary) }
        }
    }

    private func set(_ s: RsvpStatus) {
        onChange(s)
        Task {
            let _: EventDetail? = try? await model.api.send("PUT", "/events/\(eventId)/rsvps/\(player.id)", body: ["status": s.rawValue])
        }
    }
}

/// Programme-style day divider: "SATURDAY  NOV 21 ———", with today in cone orange.
struct DayHeader: View {
    let day: Date
    var body: some View {
        let cal = Calendar.current
        let rel: String? = cal.isDateInToday(day) ? tr("Today") : cal.isDateInTomorrow(day) ? tr("Tomorrow") : nil
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text((rel ?? day.formatted(.dateTime.locale(L10n.locale).weekday(.wide))).uppercased())
                .font(Theme.display(24))
                .foregroundStyle(cal.isDateInToday(day) ? Theme.cone : .primary)
            Text((rel != nil ? day.formatted(.dateTime.locale(L10n.locale).weekday(.wide).month(.abbreviated).day()) : day.formatted(.dateTime.locale(L10n.locale).month(.abbreviated).day())).uppercased())
                .font(Theme.display(16)).tracking(0.6)
                .foregroundStyle(.secondary)
            Rectangle().fill(Theme.rule).frame(height: 1.5).alignmentGuide(.firstTextBaseline) { d in d[.bottom] + 6 }
        }
        .textCase(nil)
        .padding(.top, 8)
    }
}
