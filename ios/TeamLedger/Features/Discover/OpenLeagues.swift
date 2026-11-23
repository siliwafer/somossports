import SwiftUI

/// Leagues taking registrations: players (or a teen) sign up on their own and the league places them on a team.
/// Your sign-ups sit above them, with where each one stands.
struct OpenLeaguesSection: View {
    @Environment(AppModel.self) private var model
    @State private var leagues: [League] = []
    @State private var signups: [FreeAgent] = []
    @State private var signingUp: Division?
    @State private var done: Set<String> = []
    @State private var error: String?

    private var players: [Player] { (model.household?.players ?? []).filter { $0.age >= 13 || $0.id == model.roles?.selfPlayerId } }

    var body: some View {
        Group {
            if !signups.isEmpty {
                Section {
                    ForEach(signups) { f in
                        HStack(alignment: .firstTextBaseline) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(f.leagueName) · \(f.divisionName)").font(.barlow(.body, .semibold))
                                Text("\(f.orgName) · \(f.playerName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text(f.status == "placed" ? tr("On {0}", f.teamName ?? tr("a team")) : tr("Waiting for a team"))
                                .font(.barlow(.caption, .bold)).foregroundStyle(f.status == "placed" ? Theme.going : Theme.maybe)
                        }
                        .swipeActions { if f.status == "waiting" { Button(tr("Withdraw"), role: .destructive) { withdraw(f) } } }
                    }
                    ErrorBanner(message: error)
                } header: {
                    SectionHeading(tr("Your league sign-ups"), count: signups.count)
                } footer: {
                    Text(tr("Swipe a sign-up that's still waiting to withdraw it.")).font(.barlow(.footnote))
                }
                .listRowBackground(Theme.card)
            }
            if !leagues.isEmpty {
                Section {
                    ForEach(leagues) { l in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(l.name).font(.barlow(.body, .semibold))
                            Text("\(Sport.of(l.sport).label) · \(l.orgName) · \(l.season)").font(.barlow(.caption)).foregroundStyle(.secondary)
                            ForEach(l.divisions) { d in
                                HStack {
                                    Text("\(d.name)\(d.ageGroup.map { " · \($0)" } ?? "")").font(.barlow(.subheadline))
                                    Spacer()
                                    if done.contains(d.id) { Text(tr("Signed up")).font(.barlow(.caption, .bold)).foregroundStyle(Theme.going) }
                                    else if !players.isEmpty { Button(tr("Sign up")) { signingUp = d }.buttonStyle(.bordered).font(.barlow(.caption, .bold)) }
                                }
                            }
                        }
                        .padding(.vertical, 4)
                    }
                    if players.isEmpty { Text(tr("Add yourself as a player (Me → Subbing) to sign up for a league on your own.")).font(.barlow(.caption)).foregroundStyle(.secondary) }
                } header: { SectionHeading(tr("Leagues taking players")) }
                .listRowBackground(Theme.card)
            }
        }
        .task {
            leagues = (try? await model.api.get("/leagues")) ?? []
            await loadSignups()
        }
        .sheet(item: $signingUp) { d in FreeAgentForm(division: d, players: players) { done.insert(d.id); Task { await loadSignups() } } }
    }

    private func loadSignups() async { signups = (try? await model.api.get("/me/free-agents")) ?? [] }

    private func withdraw(_ f: FreeAgent) {
        Task {
            do { try await model.api.send("DELETE", "/free-agents/\(f.id)"); await loadSignups(); error = nil } catch { self.error = error.localizedDescription }
        }
    }
}

private struct FreeAgentForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let division: Division
    let players: [Player]
    let signedUp: () -> Void
    @State private var playerId = ""
    @State private var positions = ""
    @State private var note = ""
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                if players.count > 1 {
                    Picker(tr("Who"), selection: $playerId) { ForEach(players) { Text($0.firstName).tag($0.id) } }
                }
                TextField(tr("Positions (or any)"), text: $positions)
                TextField(tr("Anything the league should know"), text: $note)
                ErrorBanner(message: error)
            }
            .navigationTitle(division.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(tr("Sign up")) { send() } }
            }
            .onAppear { playerId = players.first?.id ?? "" }
        }
    }

    private func send() {
        Task {
            do {
                try await model.api.send("POST", "/divisions/\(division.id)/free-agents", body: ["playerId": JSONValue.opt(playerId), "positions": .opt(positions), "note": .opt(note)] as JSONBody)
                signedUp()
                dismiss()
            } catch { self.error = error.localizedDescription }
        }
    }
}
