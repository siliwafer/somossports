import SwiftUI

/// Me → Playing: subbing for other teams and league sign-ups, on a screen of its own.
struct PlayingView: View {
    var body: some View {
        List { PlayingSection() }
            .listSectionSpacing(18)
            .paper()
            .navigationTitle(tr("Playing"))
            .navigationBarTitleDisplayMode(.inline)
    }
}

/// The settings behind Me → Playing. Goes inside a List.
struct PlayingSection: View {
    @Environment(AppModel.self) private var model
    @State private var avail: SubAvailability?
    @State private var signups: [FreeAgent] = []
    @State private var birthday = Calendar.current.date(byAdding: .year, value: -30, to: .now)!
    @State private var saved = false
    @State private var error: String?

    /// Teens and adults can sub; younger kids play on their own teams only.
    private var who: [Player] { (model.household?.players ?? []).filter { $0.age >= 13 || $0.id == model.roles?.selfPlayerId } }

    var body: some View {
        Section {
            if model.roles?.selfPlayerId == nil && who.isEmpty {
                Text(tr("Do you play? Add yourself as a player so leagues can put you on a team and teams can ask you to sub.")).font(.barlow(.callout))
                DatePicker(tr("Your birthday"), selection: $birthday, in: ...Date.now, displayedComponents: .date)
                Button(tr("Add me as a player")) { addSelf() }.font(.barlow(.body, .bold))
            }
            if var a = avail, model.roles?.selfPlayerId != nil || !who.isEmpty {
                Toggle(tr("Available to sub for other teams"), isOn: Binding(get: { a.available }, set: { a.available = $0; avail = a; saved = false }))
                if a.available {
                    if who.count > 1 {
                        Picker(tr("Who would play"), selection: Binding(get: { a.playerId ?? who.first?.id ?? "" }, set: { a.playerId = $0; avail = a })) {
                            ForEach(who) { Text($0.firstName).tag($0.id) }
                        }
                    }
                    NavigationLink {
                        SportPicker(selected: Binding(get: { Set(avail?.sports ?? []) }, set: { avail?.sports = Array($0).sorted(); saved = false })).paper()
                    } label: {
                        LabeledContent(tr("Sports"), value: a.sports.isEmpty ? tr("Choose") : a.sports.map { Sport.of($0).label }.joined(separator: ", "))
                    }
                    TextField(tr("Positions (e.g. goalkeeper)"), text: Binding(get: { a.positions ?? "" }, set: { a.positions = $0; avail = a; saved = false }))
                    TextField(tr("Town"), text: Binding(get: { a.city ?? "" }, set: { a.city = $0; avail = a; saved = false }))
                }
                Button(saved ? tr("Saved") : tr("Save")) { save() }.disabled(saved).font(.barlow(.body, .bold))
            }
            ForEach(signups) { f in
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(f.leagueName) · \(f.divisionName)").font(.barlow(.body, .semibold))
                    Text("\(f.orgName) · \(f.playerName) · \(f.status == "placed" ? tr("on {0}", f.teamName ?? tr("a team")) : tr("waiting for a team"))").font(.barlow(.caption)).foregroundStyle(.secondary)
                }
                .swipeActions { if f.status == "waiting" { Button(tr("Withdraw"), role: .destructive) { withdraw(f) } } }
            }
            NavigationLink { DiscoverView() } label: { Label(tr("Find a league to join on your own"), systemImage: "magnifyingglass") }
            ErrorBanner(message: error)
        } footer: {
            Text(tr("Teams that are short can ask you to sub, and leagues can put you on a team.")).font(.barlow(.footnote))
        }
        .listRowBackground(Theme.card)
        .task { await load() }
    }

    private func load() async {
        avail = try? await model.api.get("/me/sub-availability")
        signups = (try? await model.api.get("/me/free-agents")) ?? []
    }

    private func addSelf() {
        Task {
            do {
                let f = DateFormatter()
                f.dateFormat = "yyyy-MM-dd"
                model.roles = try await model.api.send("POST", "/me/player", body: ["birthdate": f.string(from: birthday)])
                try? await model.refreshMe()
                await load()
            } catch { self.error = error.localizedDescription }
        }
    }

    private func save() {
        guard let a = avail else { return }
        Task {
            do {
                avail = try await model.api.send("PUT", "/me/sub-availability", body: a)
                saved = true
                error = nil
            } catch { self.error = error.localizedDescription }
        }
    }

    private func withdraw(_ f: FreeAgent) {
        Task {
            try? await model.api.send("DELETE", "/free-agents/\(f.id)")
            await load()
        }
    }
}

private struct SportPicker: View {
    @Binding var selected: Set<String>
    var body: some View {
        List(Sport.all.filter { !$0.solo }, id: \.id) { s in
            Button {
                if selected.contains(s.id) { selected.remove(s.id) } else { selected.insert(s.id) }
            } label: {
                HStack {
                    Label(s.label, systemImage: s.symbol)
                    Spacer()
                    if selected.contains(s.id) { Image(systemName: "checkmark").foregroundStyle(Theme.pitch) }
                }
            }
            .foregroundStyle(.primary)
            .listRowBackground(Theme.card)
        }
        .navigationTitle(tr("Sports you'll sub in"))
    }
}
