import SwiftUI

nonisolated struct PastGame: Codable, Sendable, Hashable, Identifiable {
    var id: String { eventId }
    let eventId: String
    let startsAt: Date
    let type: String
    let title: String?
    let opponent: String?
    let homeAway: String?
    let locationName: String?
    let us: Int?
    let them: Int?
    /// W, L or T once the score is final.
    let result: String?
    let hasVideo: Bool
}

/// Team page: games already played, newest first, with the score and result. Goes inside a List.
struct PastGamesSection: View {
    @Environment(AppModel.self) private var model
    let teamId: String
    @State private var games: [PastGame] = []
    @State private var all = false

    private var record: [Int] { ["W", "L", "T"].map { r in games.filter { $0.result == r }.count } }

    var body: some View {
        Section {
            ForEach(all ? games : Array(games.prefix(5))) { g in
                NavigationLink(value: EventRoute(id: g.eventId)) {
                    HStack(spacing: 12) {
                        Text(g.result.map { tr($0) } ?? "–")
                            .font(Theme.display(17, relativeTo: .headline))
                            .foregroundStyle(g.result == "W" || g.result == "L" ? Theme.onFill : .secondary)
                            .frame(width: 30, height: 30)
                            .background(g.result == "W" ? Theme.going : g.result == "L" ? Theme.out : Theme.line.opacity(0.6), in: .rect(cornerRadius: 7))
                            .accessibilityLabel(g.result == "W" ? tr("Won") : g.result == "L" ? tr("Lost") : g.result == "T" ? tr("Tied") : tr("No score"))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(g.opponent.map { tr("vs {0}", $0) } ?? g.title ?? tr("Game")).font(.barlow(.body, .semibold)).lineLimit(1)
                            Text([g.startsAt.formatted(.dateTime.locale(L10n.locale).weekday(.abbreviated).month(.abbreviated).day()), g.locationName].compactMap { $0 }.joined(separator: " · "))
                                .font(.barlow(.caption)).foregroundStyle(.secondary).lineLimit(1)
                        }
                        Spacer(minLength: 6)
                        if g.hasVideo { Image(systemName: "play.rectangle.fill").foregroundStyle(Theme.pitch).accessibilityLabel(tr("Video")) }
                        if let us = g.us, let them = g.them {
                            Text("\(us)–\(them)").font(Theme.display(20, relativeTo: .title3)).monospacedDigit()
                        } else {
                            Text(tr("No score")).font(.barlow(.caption)).foregroundStyle(.tertiary)
                        }
                    }
                }
                .listRowBackground(Theme.card)
            }
            if games.isEmpty {
                Text(tr("No games played yet.")).foregroundStyle(.secondary).listRowBackground(Theme.card)
            }
            if games.count > 5 {
                Button(all ? tr("Show fewer") : tr("Show all {0}", games.count)) { withAnimation { all.toggle() } }
                    .font(.barlow(.body, .semibold)).listRowBackground(Theme.card)
            }
        } header: {
            HStack {
                SectionHeading(tr("Past games"))
                Spacer()
                if record.reduce(0, +) > 0 {
                    Text(record[2] > 0 ? tr("{0}–{1}–{2}", record[0], record[1], record[2]) : tr("{0}–{1}", record[0], record[1]))
                        .font(Theme.display(18, relativeTo: .headline)).foregroundStyle(.secondary)
                }
            }
        }
        .task(id: teamId) { games = (try? await model.api.get("/teams/\(teamId)/past-games")) ?? games }
    }
}
