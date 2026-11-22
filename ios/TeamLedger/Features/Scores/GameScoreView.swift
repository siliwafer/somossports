import SwiftUI

/// Live score: a scoreboard for everyone, and the scorebook for whoever keeps
/// score (coaches, a ref on the game, or a parent the coach hands it to).
/// Goes inside a List.
struct GameScoreSection: View {
    @Environment(AppModel.self) private var model
    let eventId: String
    var compact = false
    @State private var sheet: GameSheet?
    @State private var player: String = ""
    @State private var busy = false
    @State private var error: String?
    @State private var confirmFinal = false

    private var s: LiveScore? { sheet?.score }
    private func label(_ id: String) -> String { sheet?.kinds.first { $0.id == id }?.label ?? id }

    var body: some View {
        Group {
            if let sheet, sheet.score != nil || sheet.canKeep {
                Section {
                    if let s { board(s) }
                    if sheet.canKeep && !compact { keeper(sheet) }
                    if let recap = sheet.recap { Text(recap).font(.barlow(.callout)).padding(.vertical, 4) }
                    if !compact {
                        let log = sheet.canKeep ? sheet.stats : sheet.stats.filter { $0.points > 0 }
                        ForEach(log.reversed()) { x in
                            HStack {
                                Text("\(x.period.map { tr($0) } ?? "") \(x.createdAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))").font(.barlow(.caption)).foregroundStyle(.secondary)
                                Text("\(x.side == "them" ? (s?.opponent ?? tr("Them")) : (x.playerName ?? tr("Team"))): \(label(x.stat))").font(.barlow(.subheadline))
                                Spacer()
                            }
                            .swipeActions {
                                if sheet.canKeep && s?.isLive == true {
                                    Button(tr("Undo"), role: .destructive) { act { try await model.api.send("DELETE", "/stats/\(x.id)") as GameSheet } }
                                }
                            }
                        }
                    }
                    ErrorBanner(message: error)
                } header: { SectionHeading(tr("Score")) }
                .listRowBackground(Theme.card)
            }
        }
        .task(id: eventId) {
            await load()
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                if sheet?.score?.isLive == true && !busy { await load() }
            }
        }
        .confirmationDialog(tr("End the game and send everyone the final score?"), isPresented: $confirmFinal, titleVisibility: .visible) {
            Button(tr("Final")) { set(["status": .string("final")]) }
        }
    }

    private func board(_ s: LiveScore) -> some View {
        HStack {
            VStack(alignment: .leading) {
                Kicker(s.teamName, color: .secondary, size: 12)
                Text("\(s.us)").font(Theme.display(compact ? 34 : 48, relativeTo: .largeTitle)).monospacedDigit()
            }
            Spacer()
            VStack(spacing: 2) {
                if s.isLive { Label(tr("Live"), systemImage: "circle.fill").font(.barlow(.caption, .bold)).foregroundStyle(.red).symbolEffect(.pulse) } else { Text(tr("FINAL")).font(.barlow(.caption, .bold)) }
                if let p = s.period { Text(tr(p)).font(.barlow(.caption)).foregroundStyle(.secondary) }
            }
            Spacer()
            VStack(alignment: .trailing) {
                Kicker(s.opponent ?? tr("Opponent"), color: .secondary, size: 12)
                Text("\(s.them)").font(Theme.display(compact ? 34 : 48, relativeTo: .largeTitle)).monospacedDigit()
            }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private func keeper(_ sheet: GameSheet) -> some View {
        if s == nil {
            Button(tr("Start keeping score"), systemImage: "bolt.fill") { set(["period": .string(sheet.periods.first ?? "")]) }
                .font(.barlow(.body, .bold))
            Text(tr("Everyone on the team sees the score live, and gets the final with a recap.")).font(.barlow(.caption)).foregroundStyle(.secondary)
        } else if s?.isLive == true {
            Picker(tr("Period"), selection: Binding(get: { s?.period ?? "" }, set: { set(["period": .string($0)]) })) {
                ForEach(sheet.periods, id: \.self) { Text(tr($0)).tag($0) }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    chip(tr("Team"), on: player.isEmpty) { player = "" }
                    ForEach(sheet.players) { p in chip("\(p.jersey.map { "#\($0) " } ?? "")\(p.firstName)", on: player == p.id) { player = p.id } }
                }
            }
            FlowButtons(kinds: sheet.kinds) { k in stat(k.id, side: "us") }
            HStack {
                Text(s?.opponent ?? tr("Them")).font(.barlow(.subheadline, .bold))
                ForEach(Array(Set(sheet.kinds.filter { $0.points > 0 }.map(\.points))).sorted(), id: \.self) { p in
                    Button("+\(p)") { if let k = sheet.kinds.first(where: { $0.points == p }) { stat(k.id, side: "them") } }.buttonStyle(.bordered)
                }
                Spacer()
                Button(tr("Final"), role: .destructive) { confirmFinal = true }.buttonStyle(.bordered)
            }
            HStack {
                Button(tr("−1 us")) { set(["us": .int(max(0, (s?.us ?? 0) - 1))]) }.disabled((s?.us ?? 0) == 0)
                Button(tr("−1 them")) { set(["them": .int(max(0, (s?.them ?? 0) - 1))]) }.disabled((s?.them ?? 0) == 0)
            }
            .buttonStyle(.borderless).font(.barlow(.caption, .bold))
        } else {
            Button(tr("Reopen to fix the score")) { set(["status": .string("live")]) }.font(.barlow(.subheadline))
        }
        if !sheet.helpers.isEmpty {
            Picker(tr("Scorekeeper"), selection: Binding(get: { sheet.scorekeeper?.id ?? "" }, set: { id in
                act { try await model.api.send("PUT", "/events/\(eventId)/scorekeeper", body: ["userId": id.isEmpty ? JSONValue.null : .string(id)] as JSONBody) as GameSheet }
            })) {
                Text(tr("Coaches only")).tag("")
                ForEach(sheet.helpers) { Text($0.name).tag($0.id) }
            }
        }
    }

    private func chip(_ text: String, on: Bool, _ tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            Text(text).font(.barlow(.subheadline, .semibold)).padding(.horizontal, 10).padding(.vertical, 5)
                .background(on ? Theme.pitch : Color.secondary.opacity(0.12), in: .capsule)
                .foregroundStyle(on ? Theme.onFill : .primary)
        }
        .buttonStyle(.plain)
    }

    private func load() async {
        do { sheet = try await model.api.get("/events/\(eventId)/score") } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }

    private func act(_ op: @escaping () async throws -> GameSheet) {
        busy = true
        error = nil
        Task {
            do { sheet = try await op() } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
    private func set(_ body: JSONBody) { act { try await model.api.send("PUT", "/events/\(eventId)/score", body: body) } }
    private func stat(_ id: String, side: String) {
        act { try await model.api.send("POST", "/events/\(eventId)/stats", body: ["stat": .string(id), "side": .string(side), "playerId": side == "us" ? .opt(player) : .null] as JSONBody) }
    }
}

/// Stat buttons that wrap onto new lines.
private struct FlowButtons: View {
    let kinds: [StatKind]
    let tap: (StatKind) -> Void
    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: 6)], spacing: 6) {
            ForEach(kinds) { k in
                Button { tap(k) } label: {
                    Text(k.points > 1 ? "\(k.label) +\(k.points)" : k.label).font(.barlow(.subheadline, .bold)).frame(maxWidth: .infinity).padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .tint(k.points > 0 ? Theme.pitch : Color.secondary.opacity(0.5))
            }
        }
    }
}
