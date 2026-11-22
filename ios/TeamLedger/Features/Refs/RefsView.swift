import SwiftUI

/// Your ref profile and the games you're reffing, with teams and rosters.
struct RefsView: View {
    @Environment(AppModel.self) private var model
    @State private var data: RefsMe?
    @State private var editing = false
    @State private var open: String?
    @State private var error: String?

    var body: some View {
        List {
            if let d = data {
                Section {
                    if let p = d.profile {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(tr("You ref {0}", p.sports.map { Sport.of($0).label }.joined(separator: ", "))).font(.barlow(.body, .semibold))
                            Text("\(p.city ?? "") · \(p.available ? tr("taking new games") : tr("not taking new games"))").font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                        Button(tr("Edit profile"), systemImage: "pencil") { editing = true }
                    } else {
                        Text(tr("Turn on a ref profile and rec centers, leagues and coaches can assign you to games or ask you to ref. You'll see each game's time, place, teams and rosters here."))
                            .font(.barlow(.callout)).foregroundStyle(.secondary)
                        Button(tr("Set up a ref profile"), systemImage: "figure.run") { editing = true }.font(.barlow(.body, .bold))
                    }
                }
                .listRowBackground(Theme.card)

                Section {
                    ForEach(d.games) { g in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Kicker([Sport.of(g.sport).label, trv(g.role), g.orgName].compactMap { $0 }.joined(separator: " · "), color: Theme.cone, size: 12)
                                Spacer()
                                Kicker(g.status == "requested" ? tr("Asked") : tr("Confirmed"), color: g.status == "requested" ? Theme.maybe : Theme.going, size: 11)
                            }
                            Text(g.title).font(Theme.display(19, relativeTo: .headline))
                            Text("\(g.startsAt.formatted(.dateTime.locale(L10n.locale).weekday().month().day().hour().minute())) – \(g.endsAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))").font(.barlow(.subheadline))
                            if let loc = g.locationName {
                                if let m = g.mapsUrl, let url = URL(string: m) { Link("\(loc) ↗", destination: url).font(.barlow(.caption)) } else { Text(loc).font(.barlow(.caption)) }
                            }
                            if let n = g.note { Text("“\(n)” · \(g.assignedBy ?? "")").font(.barlow(.caption)).foregroundStyle(.secondary) }
                            if !g.otherRefs.isEmpty { Text(tr("Also reffing: ") + g.otherRefs.map { "\($0.name) (\($0.role))" }.joined(separator: ", ")).font(.barlow(.caption)).foregroundStyle(.secondary) }
                            HStack {
                                if g.status == "requested" {
                                    Button(tr("I'll ref it")) { answer(g, "accept") }.buttonStyle(.borderedProminent)
                                    Button(tr("Can't make it")) { answer(g, "decline") }.buttonStyle(.bordered)
                                } else {
                                    Button(tr("Back out")) { answer(g, "decline") }.buttonStyle(.bordered)
                                }
                                Spacer()
                                Button(open == g.id ? tr("Hide rosters") : tr("Rosters")) { open = open == g.id ? nil : g.id }.buttonStyle(.borderless)
                            }
                            .font(.barlow(.caption, .bold))
                            if open == g.id {
                                ForEach(g.teams) { t in
                                    VStack(alignment: .leading, spacing: 2) {
                                        HStack { KidDot(hex: t.color); Text(t.name).font(.barlow(.subheadline, .bold)) }
                                        Text(tr("Coach: ") + t.coaches.joined(separator: ", ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                                        ForEach(Array(t.roster.enumerated()), id: \.offset) { _, p in
                                            Text("\(p.jersey ?? "–")  \(p.firstName) \(p.lastName)").font(.barlow(.caption)).monospacedDigit()
                                        }
                                    }
                                    .padding(.top, 4)
                                }
                            }
                        }
                        .padding(.vertical, 4)
                        .listRowBackground(Theme.card)
                    }
                    if d.games.isEmpty { Text(tr("No games yet.")).font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card) }
                } header: { SectionHeading(tr("Your games"), count: d.games.count) }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .paper()
        .navigationTitle(tr("Refereeing"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $editing, onDismiss: { Task { await load() } }) { RefProfileForm(profile: data?.profile) }
    }

    private func load() async {
        do { data = try await model.api.get("/refs/me") } catch { self.error = error.localizedDescription }
    }
    private func answer(_ g: RefGame, _ action: String) {
        Task {
            do { try await model.api.send("POST", "/refs/assignments/\(g.assignmentId)", body: ["action": action]); await load() } catch { self.error = error.localizedDescription }
        }
    }
}

private struct RefProfileForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let profile: RefProfile?
    @State private var sports: Set<String> = []
    @State private var city = ""
    @State private var bio = ""
    @State private var available = true
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section(tr("Sports you ref")) {
                    ForEach(Sport.all) { s in
                        PickRow(on: sports.contains(s.id)) { if sports.contains(s.id) { sports.remove(s.id) } else { sports.insert(s.id) } } label: {
                            Label(s.label, systemImage: s.symbol)
                        }
                    }
                }
                TextField(tr("Town or city"), text: $city)
                TextField(tr("Certifications, experience"), text: $bio, axis: .vertical)
                Toggle(tr("Taking new games"), isOn: $available)
                if profile != nil {
                    Button(tr("Turn off ref profile"), role: .destructive) { save(enabled: false) }
                }
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle(tr("Ref profile"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(tr("Save")) { save(enabled: true) } }
            }
            .onAppear {
                sports = Set(profile?.sports ?? []); city = profile?.city ?? ""; bio = profile?.bio ?? ""; available = profile?.available ?? true
            }
        }
    }

    private func save(enabled: Bool) {
        Task {
            do {
                let body: JSONBody = enabled
                    ? ["sports": .array(sports.sorted().map { .string($0) }), "city": .opt(city), "bio": .opt(bio), "available": .bool(available)]
                    : ["enabled": .bool(false)]
                try await model.api.send("PUT", "/refs/me", body: body)
                dismiss()
            } catch { self.error = error.localizedDescription }
        }
    }
}
