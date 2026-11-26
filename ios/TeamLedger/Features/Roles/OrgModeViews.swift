import SwiftUI

/// Switch between your own view and organizer mode for one of your organizations.
struct OrgModeMenu: View {
    @Environment(AppModel.self) private var model
    /// Drawn as a square page-header button rather than a toolbar item.
    var inHeader = false
    var body: some View {
        if let orgs = model.roles?.orgs, !orgs.isEmpty {
            Menu {
                Picker(tr("Viewing as"), selection: Binding(get: { model.orgMode }, set: { model.orgMode = $0 })) {
                    Text(tr("{0} (you)", model.user?.name.split(separator: " ").first.map(String.init) ?? tr("Me"))).tag("")
                    ForEach(orgs) { o in Label(o.name, systemImage: "trophy").tag(o.id) }
                }
            } label: {
                if inHeader {
                    HeaderButtonLabel(symbol: model.orgMode.isEmpty ? "person.crop.circle" : "trophy.fill")
                } else {
                    Image(systemName: model.orgMode.isEmpty ? "person.crop.circle" : "trophy.fill")
                }
            }
            .accessibilityLabel(tr("Viewing as"))
        }
    }
}

/// Organizer mode's Today: every game on every field, and what needs the organizer.
struct OrgTodayView: View {
    @Environment(AppModel.self) private var model
    let orgId: String
    @State private var t: OrgToday?
    @State private var error: String?
    @State private var scores: [String: (String, String)] = [:]

    var body: some View {
        List {
            if let t {
                Section {
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                        Tile(value: "\(t.games.count)", label: tr("games today"))
                        Tile(value: "\(t.scoresToEnter.count)", label: tr("scores to enter"), warn: !t.scoresToEnter.isEmpty)
                        Tile(value: "\(t.needRefs.count)", label: tr("games without a ref"), warn: !t.needRefs.isEmpty)
                        Tile(value: money(t.unpaid.cents), label: tr("{0} league fees unpaid", t.unpaid.count), warn: t.unpaid.count > 0)
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                    HStack {
                        NavigationLink(tr("Leagues"), value: OrgRoute(id: t.org.id))
                        if let c = t.channelId {
                            Spacer()
                            Button(tr("Coaches channel")) { model.pendingChannelId = c; model.selectedTab = .chat }
                        }
                    }
                    .font(.barlow(.subheadline, .bold))
                    .buttonStyle(.bordered)
                    .listRowBackground(Color.clear)
                }

                let fields = Dictionary(grouping: t.games) { $0.locationName ?? tr("No field set") }
                if fields.isEmpty {
                    Section { Text(tr("No league games today.")).foregroundStyle(.secondary) } header: { SectionHeading(tr("Today on every field")) }
                        .listRowBackground(Theme.card)
                }
                ForEach(fields.keys.sorted(), id: \.self) { f in
                    Section {
                        ForEach(fields[f]!) { g in OrgGameRow(game: g) }
                    } header: { SectionHeading(f) }
                    .listRowBackground(Theme.card)
                }

                if !t.scoresToEnter.isEmpty {
                    Section {
                        ForEach(t.scoresToEnter) { g in
                            VStack(alignment: .leading, spacing: 6) {
                                Text(g.label).font(.barlow(.body, .semibold))
                                Text("\(g.divisionName) · \(g.startsAt?.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted).locale(L10n.locale)) ?? "")").font(.barlow(.caption)).foregroundStyle(.secondary)
                                HStack {
                                    TextField(g.home?.name ?? tr("Home"), text: binding(g.matchId, home: true)).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                                    TextField(g.away?.name ?? tr("Away"), text: binding(g.matchId, home: false)).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                                    Button(tr("Save")) { enter(g) }.buttonStyle(.borderedProminent)
                                }
                            }
                        }
                    } header: { SectionHeading(tr("Scores to enter"), count: t.scoresToEnter.count) }
                    .listRowBackground(Theme.card)
                }

                if !t.needRefs.isEmpty {
                    Section {
                        ForEach(t.needRefs) { g in
                            NavigationLink(value: OrgRoute(id: t.org.id)) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(g.label).font(.barlow(.body, .semibold))
                                    Text("\(g.startsAt?.formatted(Date.FormatStyle(date: .abbreviated, time: .shortened).locale(L10n.locale)) ?? tr("TBD")) · \(g.locationName ?? "")").font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                        }
                    } header: { SectionHeading(tr("Games without a ref"), count: t.needRefs.count) }
                    .listRowBackground(Theme.card)
                }

                if !t.registrations.isEmpty {
                    Section {
                        ForEach(t.registrations) { r in
                            VStack(alignment: .leading, spacing: 6) {
                                Text(r.teamName).font(.barlow(.body, .semibold))
                                Text("\(r.leagueName) · \(r.divisionName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                                HStack {
                                    Button(tr("Accept")) { decide(r, "accept") }.buttonStyle(.borderedProminent)
                                    Button(tr("Decline")) { decide(r, "decline") }.buttonStyle(.bordered)
                                }
                            }
                        }
                    } header: { SectionHeading(tr("Teams waiting to join"), count: t.registrations.count) }
                    .listRowBackground(Theme.card)
                }

                if !t.freeAgents.isEmpty {
                    Section {
                        ForEach(t.freeAgents) { f in
                            NavigationLink(value: OrgRoute(id: t.org.id)) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(f.playerName) · \(f.age)").font(.barlow(.body, .semibold))
                                    Text("\(f.leagueName) · \(f.divisionName) · \(f.positions ?? tr("Any position"))").font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                        }
                    } header: { SectionHeading(tr("Players looking for a team"), count: t.freeAgents.count) }
                    .listRowBackground(Theme.card)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(16)
        .navigationTitle(t?.org.name ?? tr("Organizer"))
        .navigationDestination(for: OrgRoute.self) { OrgDetailView(orgId: $0.id).paper() }
        .refreshable { await load() }
        .task(id: orgId) { await load(); while !Task.isCancelled { try? await Task.sleep(for: .seconds(30)); await load() } }
    }

    private func binding(_ id: String, home: Bool) -> Binding<String> {
        Binding(get: { home ? scores[id]?.0 ?? "" : scores[id]?.1 ?? "" }, set: { v in
            var cur = scores[id] ?? ("", "")
            if home { cur.0 = v } else { cur.1 = v }
            scores[id] = cur
        })
    }

    private func load() async {
        let start = Calendar.current.startOfDay(for: .now)
        let f = ISO8601.withFraction
        do {
            t = try await model.api.get("/orgs/\(orgId)/today?from=\(f.string(from: start))&to=\(f.string(from: start.addingTimeInterval(86400)))")
            error = nil
        } catch is CancellationError {
        } catch { self.error = error.userMessage }
    }

    private func enter(_ g: OrgGame) {
        guard let s = scores[g.matchId], let h = Int(s.0), let a = Int(s.1) else { error = tr("Enter both scores"); return }
        Task {
            do {
                try await model.api.send("POST", "/matches/\(g.matchId)/score", body: ["homeScore": JSONValue.int(h), "awayScore": .int(a)] as JSONBody)
                await load()
            } catch { self.error = error.userMessage }
        }
    }

    private func decide(_ r: OrgToday.Registration, _ action: String) {
        Task {
            do {
                try await model.api.send("POST", "/divisions/\(r.divisionId)/teams/\(r.teamId)", body: ["action": JSONValue.string(action)] as JSONBody)
                await load()
            } catch { self.error = error.userMessage }
        }
    }
}

nonisolated struct OrgRoute: Hashable, Sendable { let id: String }

private struct Tile: View {
    let value: String
    let label: String
    var warn = false
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(Theme.display(28, relativeTo: .title))
            Text(label).font(.barlow(.caption)).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(Theme.card, in: .rect(cornerRadius: 12))
        .overlay(alignment: .top) { if warn { Rectangle().fill(Theme.cone).frame(height: 3).clipShape(.rect(cornerRadius: 2)) } }
    }
}

struct OrgGameRow: View {
    let game: OrgGame
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Text(game.startsAt?.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)) ?? tr("TBD")).font(.barlow(.subheadline, .bold)).frame(width: 72, alignment: .leading)
            VStack(alignment: .leading, spacing: 3) {
                Text(game.label).font(.barlow(.body, .semibold))
                Text("\(Sport.of(game.sport).label) · \(game.leagueName) · \(game.divisionName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                HStack(spacing: 8) {
                    if let l = game.live { Text(tr("● Live {0}–{1}{2}", l.home, l.away, l.period.map { " · \($0)" } ?? "")).foregroundStyle(.red) }
                    if game.status == "final" { Text(tr("Final {0}–{1}", game.homeScore ?? 0, game.awayScore ?? 0)) }
                    Text(game.refs.isEmpty ? tr("No ref") : tr("Ref: {0}", game.refs.map(\.name).joined(separator: ", "))).foregroundStyle(game.refs.isEmpty ? Theme.cone : .secondary)
                }
                .font(.barlow(.caption, .bold))
            }
        }
        .padding(.vertical, 2)
    }
}

/// Organizer mode's Schedule: a day at a time, games grouped by field.
struct OrgScheduleView: View {
    @Environment(AppModel.self) private var model
    let orgId: String
    @State private var weekStart = Calendar.current.startOfDay(for: .now)
    @State private var selected = 0
    @State private var week: OrgSchedule?
    @State private var error: String?

    private var days: [Date] { (0..<7).map { Calendar.current.date(byAdding: .day, value: $0, to: weekStart)! } }
    private func games(on d: Date) -> [OrgGame] { (week?.games ?? []).filter { g in g.startsAt.map { Calendar.current.isDate($0, inSameDayAs: d) } ?? false } }

    var body: some View {
        List {
            Section {
                HStack(spacing: 4) {
                    Button { move(-7) } label: { Image(systemName: "chevron.left") }.buttonStyle(.borderless).accessibilityLabel(tr("Earlier"))
                    ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                        Button { selected = i } label: {
                            VStack(spacing: 2) {
                                Text(d.formatted(.dateTime.locale(L10n.locale).weekday(.abbreviated))).font(.barlow(.caption2))
                                Text(d.formatted(.dateTime.locale(L10n.locale).day())).font(.barlow(.headline, .bold))
                                Text(games(on: d).isEmpty ? " " : "\(games(on: d).count)").font(.barlow(.caption2, .bold)).foregroundStyle(i == selected ? Theme.onFill : Theme.cone)
                            }
                            .frame(maxWidth: .infinity).padding(.vertical, 6)
                            .background(i == selected ? Theme.pitch : Color.clear, in: .rect(cornerRadius: 8))
                            .foregroundStyle(i == selected ? Theme.onFill : .primary)
                        }
                        .buttonStyle(.borderless)
                    }
                    Button { move(7) } label: { Image(systemName: "chevron.right") }.buttonStyle(.borderless).accessibilityLabel(tr("Later"))
                }
                .listRowBackground(Theme.card)
            }
            let today = games(on: days[selected])
            let fields = Dictionary(grouping: today) { $0.locationName ?? tr("No field set") }
            if today.isEmpty {
                Text(tr("No games on {0}.", days[selected].formatted(.dateTime.locale(L10n.locale).weekday(.wide).month().day()))).foregroundStyle(.secondary).listRowBackground(Theme.card)
            }
            ForEach(fields.keys.sorted(), id: \.self) { f in
                Section {
                    ForEach(fields[f]!.sorted { ($0.startsAt ?? .distantFuture) < ($1.startsAt ?? .distantFuture) }) { OrgGameRow(game: $0) }
                } header: { SectionHeading(f) }
                .listRowBackground(Theme.card)
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(tr("Fields"))
        .task(id: weekStart) { await load() }
        .refreshable { await load() }
    }

    private func move(_ n: Int) { weekStart = Calendar.current.date(byAdding: .day, value: n, to: weekStart)!; selected = 0 }

    private func load() async {
        let f = ISO8601.withFraction
        do {
            week = try await model.api.get("/orgs/\(orgId)/schedule?from=\(f.string(from: weekStart))&to=\(f.string(from: weekStart.addingTimeInterval(7 * 86400)))")
            error = nil
        } catch is CancellationError {
        } catch { self.error = error.userMessage }
    }
}
