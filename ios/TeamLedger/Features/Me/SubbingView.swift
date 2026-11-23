import SwiftUI

/// Me → Subbing: whether teams that are short can ask you (or your teen) to play, and for what.
/// Changes save as you make them. League sign-ups live in Find a team, next to the leagues.
struct SubbingView: View {
    @Environment(AppModel.self) private var model
    @State private var avail: SubAvailability?
    /// What the server has, to know when there's something new to save.
    @State private var stored: SubAvailability?
    @State private var birthday = Calendar.current.date(byAdding: .year, value: -30, to: .now)!
    @State private var status: Status = .idle
    @State private var error: String?

    enum Status: Equatable { case idle, saving, saved }

    /// Teens and adults can sub; younger kids play on their own teams only.
    private var who: [Player] { (model.household?.players ?? []).filter { $0.age >= 13 || $0.id == model.roles?.selfPlayerId } }
    private var canSub: Bool { model.roles?.selfPlayerId != nil || !who.isEmpty }
    private var needsSport: Bool { avail?.available == true && avail?.sports.isEmpty == true }

    var body: some View {
        List {
            if !canSub {
                Section {
                    Text(tr("Do you play? Add yourself as a player so teams that are short can ask you to sub, and leagues can put you on a team.")).font(.barlow(.callout))
                    DatePicker(tr("Your birthday"), selection: $birthday, in: ...Date.now, displayedComponents: .date)
                    Button(tr("Add me as a player")) { addSelf() }.font(.barlow(.body, .bold))
                    ErrorBanner(message: error)
                }
                .listRowBackground(Theme.card)
            } else if let a = avail {
                Section {
                    Toggle(isOn: bind(\.available)) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(tr("Available to sub")).font(.barlow(.body, .semibold))
                            Text(statusText).font(.barlow(.caption)).foregroundStyle(needsSport || error != nil ? Theme.maybe : .secondary)
                        }
                    }
                    .tint(Theme.pitch)
                    ErrorBanner(message: error)
                } footer: {
                    VStack(alignment: .leading, spacing: 4) {
                        if who.count == 1, let p = who.first, p.id != model.roles?.selfPlayerId { Text(tr("{0} would play.", p.firstName)).font(.barlow(.footnote, .semibold)) }
                        Text(tr("Coaches near you who are short a player can find you and ask. You choose whether to go.")).font(.barlow(.footnote))
                    }
                }
                .listRowBackground(Theme.card)

                if a.available {
                    if who.count > 1 {
                        Section {
                            Picker(tr("Who would play"), selection: Binding(get: { a.playerId ?? who.first?.id ?? "" }, set: { avail?.playerId = $0 })) {
                                ForEach(who) { Text($0.firstName).tag($0.id) }
                            }
                        }
                        .listRowBackground(Theme.card)
                    }
                    Section {
                        ForEach(Sport.all.filter { !$0.solo }, id: \.id) { s in
                            Button { toggle(s.id) } label: {
                                HStack {
                                    Label(s.label, systemImage: s.symbol)
                                    Spacer()
                                    if a.sports.contains(s.id) { Image(systemName: "checkmark").foregroundStyle(Theme.pitch).fontWeight(.semibold) }
                                }
                            }
                            .foregroundStyle(.primary)
                        }
                    } header: {
                        SectionHeading(tr("Sports"))
                    }
                    .listRowBackground(Theme.card)
                    Section {
                        TextField(tr("Positions (e.g. goalkeeper)"), text: bindText(\.positions))
                        TextField(tr("Town"), text: bindText(\.city))
                    } header: {
                        SectionHeading(tr("Details for coaches"))
                    }
                    .listRowBackground(Theme.card)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            } else {
                ErrorBanner(message: error).listRowBackground(Color.clear)
            }
        }
        .listSectionSpacing(18)
        .paper()
        .navigationTitle(tr("Subbing"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        // Save a moment after the last change, once there's something valid to save.
        .task(id: avail) {
            guard let a = avail, a != stored, !needsSport else { return }
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled else { return }
            await save(a)
        }
    }

    private var statusText: String {
        if needsSport { return tr("Pick at least one sport below.") }
        switch status {
        case .saving: return tr("Saving…")
        case .saved: return avail?.available == true ? tr("Saved. Coaches can find you.") : tr("Saved. Coaches won't see you.")
        case .idle: return avail?.available == true ? tr("Coaches can find you.") : tr("Off")
        }
    }

    private func bind(_ key: WritableKeyPath<SubAvailability, Bool>) -> Binding<Bool> {
        Binding(get: { avail?[keyPath: key] ?? false }, set: { avail?[keyPath: key] = $0 })
    }
    private func bindText(_ key: WritableKeyPath<SubAvailability, String?>) -> Binding<String> {
        Binding(get: { avail?[keyPath: key] ?? "" }, set: { avail?[keyPath: key] = $0 })
    }
    private func toggle(_ sport: String) {
        guard var a = avail else { return }
        if let i = a.sports.firstIndex(of: sport) { a.sports.remove(at: i) } else { a.sports.append(sport); a.sports.sort() }
        avail = a
    }

    private func load() async {
        do {
            var a: SubAvailability = try await model.api.get("/me/sub-availability")
            // A parent with one teen has no one to pick: it's that teen.
            if a.playerId == nil || !who.contains(where: { $0.id == a.playerId }) { a.playerId = model.roles?.selfPlayerId ?? who.first?.id }
            stored = a
            avail = a
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    private func save(_ a: SubAvailability) async {
        status = .saving
        do {
            let saved: SubAvailability = try await model.api.send("PUT", "/me/sub-availability", body: a)
            stored = saved
            // Keep anything typed while this was saving.
            if avail == a { avail = saved; stored = saved }
            status = .saved
            error = nil
        } catch {
            status = .idle
            self.error = error.localizedDescription
        }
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
}
