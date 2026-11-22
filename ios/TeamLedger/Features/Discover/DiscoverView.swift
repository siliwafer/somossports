import SwiftUI

/// Rec and club teams that coaches have listed, in any sport. Families can ask to join.
struct DiscoverView: View {
    @Environment(AppModel.self) private var model
    @State private var result: DiscoverResponse?
    @State private var query = ""
    @State private var sport: String?
    @State private var level: TeamLevel?
    @State private var gender: TeamGender?
    @State private var error: String?

    private var filterKey: String { [query, sport ?? "", level?.rawValue ?? "", gender?.rawValue ?? ""].joined(separator: "|") }

    @State private var subs: [SubRequest] = []
    @State private var offering: SubRequest?

    // Pushed from the Me tab's Teams section, inside its navigation stack.
    var body: some View {
            List {
                if !subs.isEmpty {
                    Section {
                        ForEach(subs) { r in OpenSubRow(request: r, players: model.household?.players ?? [], onOffer: { offering = r }, onWithdraw: { o in withdraw(o) }) }
                    } header: {
                        SectionHeading(tr("Subs needed this week"), count: subs.count)
                    }
                }
                OpenLeaguesSection()
                Section {
                    Filters(sports: result?.sports ?? [], sport: $sport, level: $level, gender: $gender)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                } footer: {
                    Text(tr("Teams whose coaches chose to list them. You see each team's details, never its players."))
                        .font(.barlow(.footnote))
                }
                if let teams = result?.teams {
                    Section {
                        ForEach(teams) { t in
                            NavigationLink(value: t) { DiscoverCard(team: t, players: model.household?.players ?? []) }
                                .listRowBackground(Theme.card)
                        }
                        if teams.isEmpty {
                            ContentUnavailableView(tr("No teams match"), systemImage: "magnifyingglass",
                                                   description: Text(tr("Try another sport or clear the filters.")))
                                .listRowBackground(Color.clear)
                        }
                    } header: {
                        SectionHeading(sport.map { Sport.of($0).label } ?? tr("All sports"), count: teams.count)
                    }
                } else if error == nil {
                    ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
                }
                ErrorBanner(message: error).listRowBackground(Color.clear)
            }
            .listSectionSpacing(16)
            .paper()
            .navigationTitle(tr("Find a team"))
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: tr("Team, club, town or age"))
            .navigationDestination(for: DiscoverTeam.self) { t in
                DiscoverTeamView(team: t) { await load() }.paper()
            }
            .task(id: filterKey) {
                // Wait for typing to settle before searching.
                if !query.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
                guard !Task.isCancelled else { return }
                await load()
            }
            .refreshable { await load() }
            .task { await loadSubs() }
            .sheet(item: $offering, onDismiss: { Task { await loadSubs() } }) { OfferSubView(request: $0) }
    }

    private func loadSubs() async {
        subs = (try? await model.api.get("/subs?days=7")) ?? []
    }

    private func withdraw(_ o: SubOffer) {
        Task {
            do { try await model.api.send("DELETE", "/subs/offers/\(o.id)") } catch { self.error = error.localizedDescription }
            await loadSubs()
        }
    }

    private func load() async {
        var items: [URLQueryItem] = []
        if !query.isEmpty { items.append(.init(name: "q", value: query)) }
        if let sport { items.append(.init(name: "sport", value: sport)) }
        if let level { items.append(.init(name: "level", value: level.rawValue)) }
        if let gender { items.append(.init(name: "gender", value: gender.rawValue)) }
        var c = URLComponents()
        c.queryItems = items.isEmpty ? nil : items
        do {
            result = try await model.api.get("/discover\(c.string ?? "")")
            error = nil
        } catch is CancellationError {
        } catch { self.error = error.localizedDescription }
    }
}

/// Sport chips, then level and who-plays menus.
private struct Filters: View {
    let sports: [DiscoverResponse.SportCount]
    @Binding var sport: String?
    @Binding var level: TeamLevel?
    @Binding var gender: TeamGender?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    Chip(title: tr("All sports"), symbol: "square.grid.2x2", on: sport == nil) { sport = nil }
                    ForEach(sports) { s in
                        Chip(title: s.label, symbol: Sport.of(s.id).symbol, on: sport == s.id) { sport = sport == s.id ? nil : s.id }
                    }
                }
                .padding(.horizontal, 20)
            }
            HStack(spacing: 8) {
                Menu {
                    Picker(tr("Level"), selection: $level) {
                        Text(tr("Any level")).tag(TeamLevel?.none)
                        ForEach(TeamLevel.allCases, id: \.self) { l in
                            Text(l.label).tag(TeamLevel?.some(l))
                        }
                    }
                } label: {
                    MenuPill(title: level?.label ?? tr("Any level"), on: level != nil)
                }
                Menu {
                    Picker(tr("Who plays"), selection: $gender) {
                        Text(tr("Anyone")).tag(TeamGender?.none)
                        Text(tr("Girls (and coed)")).tag(TeamGender?.some(.girls))
                        Text(tr("Boys (and coed)")).tag(TeamGender?.some(.boys))
                    }
                } label: {
                    MenuPill(title: gender.map { tr("{0} & coed", $0.label) } ?? tr("Anyone"), on: gender != nil)
                }
                if level != nil || gender != nil || sport != nil {
                    Button(tr("Clear")) { level = nil; gender = nil; sport = nil }
                        .font(.barlow(.subheadline, .semibold))
                        .foregroundStyle(Theme.cone)
                }
            }
            .padding(.horizontal, 20)
        }
        .padding(.vertical, 4)
    }
}

private struct Chip: View {
    let title: String
    let symbol: String
    let on: Bool
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Image(systemName: symbol).font(.system(size: 13, weight: .semibold))
                Text(title)
            }
                .font(.barlow(.subheadline, .semibold))
                .padding(.horizontal, 12).padding(.vertical, 7)
                .foregroundStyle(on ? Theme.onFill : Theme.rule)
                .background(on ? Theme.pitch : Theme.card, in: .capsule)
                .overlay(Capsule().stroke(on ? Color.clear : Theme.line))
        }
        .buttonStyle(.plain)
    }
}

private struct MenuPill: View {
    let title: String
    let on: Bool
    var body: some View {
        HStack(spacing: 4) {
            Text(title)
            Image(systemName: "chevron.down").font(.caption2.weight(.bold))
        }
        .font(.barlow(.subheadline, .semibold))
        .padding(.horizontal, 12).padding(.vertical, 7)
        .foregroundStyle(on ? Theme.pitch : Theme.rule)
        .background(on ? Theme.pitch.opacity(0.12) : Theme.card, in: .capsule)
        .overlay(Capsule().stroke(on ? Theme.pitch.opacity(0.4) : Theme.line))
    }
}

/// What the team is (level, ages, who plays) in one line: "Club · U12 · Girls".
private func facts(_ t: DiscoverTeam) -> String {
    [t.level.label, t.ageGroup, t.gender?.label].compactMap { $0 }.joined(separator: " · ")
}

/// Where your family stands with this team, if anywhere.
private struct Standing {
    let text: String
    let color: Color
    init?(_ t: DiscoverTeam, players: [Player]) {
        let on = players.filter { t.myPlayerIds.contains($0.id) }
        let asked = players.filter { t.pending($0.id) }
        if !on.isEmpty {
            text = tr(on.count == 1 ? "{0} plays here" : "{0} play here", on.map(\.firstName).joined(separator: " & ")); color = Theme.pitch
        } else if !asked.isEmpty {
            text = tr("Asked for ") + asked.map(\.firstName).joined(separator: " & "); color = Theme.cone
        } else if !t.recruiting {
            text = tr("Full for now"); color = .secondary
        } else {
            return nil
        }
    }
}

private struct DiscoverCard: View {
    let team: DiscoverTeam
    let players: [Player]
    var body: some View {
        let sport = Sport.of(team.sport)
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: sport.symbol)
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(Color(hex: team.color))
                .frame(width: 42, height: 42)
                .background(Color(hex: team.color).opacity(0.14), in: .rect(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 3) {
                Kicker("\(sport.label) · \(facts(team))", color: Theme.cone, size: 12)
                Text(team.name).font(Theme.display(20, relativeTo: .title3)).lineLimit(2)
                Text([team.city, team.clubName].compactMap { $0 }.joined(separator: " · "))
                    .font(.barlow(.subheadline)).foregroundStyle(.secondary)
                if let about = team.about {
                    Text(about).font(.barlow(.callout)).lineLimit(2).padding(.top, 2)
                }
                if let s = Standing(team, players: players) {
                    Text(s.text).font(.barlow(.caption, .bold)).foregroundStyle(s.color).padding(.top, 2)
                } else {
                    Text(tr("Taking new players")).font(.barlow(.caption, .bold)).foregroundStyle(Theme.pitch).padding(.top, 2)
                }
            }
        }
        .padding(.vertical, 6)
    }
}

/// One listed team: what it is, who coaches, and asking to join.
struct DiscoverTeamView: View {
    @Environment(AppModel.self) private var model
    @State var team: DiscoverTeam
    let onChange: () async -> Void
    @State private var asking = false
    @State private var error: String?

    private var players: [Player] { model.household?.players ?? [] }
    /// Kids who could still ask: not on the team and no request waiting.
    private var eligible: [Player] { players.filter { !team.myPlayerIds.contains($0.id) && !team.pending($0.id) } }

    var body: some View {
        let sport = Sport.of(team.sport)
        List {
            Section {
                VStack(alignment: .leading, spacing: 0) {
                    Rectangle().fill(Color(hex: team.color)).frame(height: 8)
                    VStack(alignment: .leading, spacing: 6) {
                        Label(sport.label, systemImage: sport.symbol)
                            .font(Theme.display(15)).foregroundStyle(Theme.cone)
                        Text(team.name).font(Theme.display(30, relativeTo: .title))
                        Text([team.city, team.clubName].compactMap { $0 }.joined(separator: " · "))
                            .font(.barlow(.subheadline)).foregroundStyle(.secondary)
                    }
                    .padding(16)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Theme.card)
            }
            Section {
                ForEach(players.filter { team.myPlayerIds.contains($0.id) || team.pending($0.id) }) { p in
                    HStack {
                        KidDot(hex: p.color)
                        Text(p.firstName).font(.barlow(.body, .semibold))
                        Spacer()
                        if team.myPlayerIds.contains(p.id) {
                            Text(tr("On the team")).font(.barlow(.subheadline, .semibold)).foregroundStyle(Theme.pitch)
                        } else {
                            Text(tr("Waiting for the coach")).font(.barlow(.subheadline)).foregroundStyle(Theme.cone)
                            Button(tr("Withdraw")) { Task { await withdraw(p) } }.font(.barlow(.subheadline, .semibold)).buttonStyle(.borderless)
                        }
                    }
                    .listRowBackground(Theme.card)
                }
                if model.user?.isGuardian != true {
                    Text(tr("A parent or guardian can ask for you to join from their TeamLedger account."))
                        .font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card)
                } else if !team.recruiting {
                    Text(tr("This team isn't taking new players right now.")).font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card)
                } else if players.isEmpty {
                    Text(tr("Add your child on the Me tab first, then ask to join.")).font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card)
                } else if !eligible.isEmpty {
                    Button { asking = true } label: {
                        Label(tr("Ask to join"), systemImage: "hand.raised.fill").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .font(.barlow(.body, .bold))
                    .controlSize(.large)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
            } header: {
                SectionHeading(tr("Joining"))
            } footer: {
                if model.user?.isGuardian == true && team.recruiting {
                    Text(tr("The coach sees your child's name and age and your note. If they accept, the schedule and team chat appear in TeamLedger."))
                        .font(.barlow(.footnote))
                }
            }
            if let about = team.about {
                Section { Text(about).font(.barlow(.body)).listRowBackground(Theme.card) } header: { SectionHeading(tr("About")) }
            }
            Section {
                Fact(tr("Level"), team.level.label, hint: team.level.hint)
                if let a = team.ageGroup { Fact(tr("Ages"), a) }
                if let g = team.gender { Fact(tr("Who plays"), g.label) }
                Fact(tr("Season"), team.season)
                if !team.coaches.isEmpty { Fact(team.coaches.count == 1 ? tr("Coach") : tr("Coaches"), team.coaches.joined(separator: ", ")) }
                Fact(tr("Team size"), team.rosterCount == 0 ? tr("New this season") : "\(team.rosterCount) players")
            } header: { SectionHeading(tr("Details")) }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(20)
        .navigationTitle(team.name)
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $asking) {
            AskToJoinView(team: team, players: eligible) { await refresh() }
        }
    }

    private func refresh() async {
        await onChange()
        if let r: DiscoverResponse = try? await model.api.get("/discover"), let t = r.teams.first(where: { $0.id == team.id }) { team = t }
    }

    private func withdraw(_ p: Player) async {
        do {
            try await model.api.send("DELETE", "/teams/\(team.id)/join?playerId=\(p.id)")
            await refresh()
        } catch { self.error = error.localizedDescription }
    }
}

private struct Fact: View {
    let label: String
    let value: String
    var hint: String?
    init(_ label: String, _ value: String, hint: String? = nil) { self.label = label; self.value = value; self.hint = hint }
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            LabeledContent {
                Text(value).font(.barlow(.body, .semibold)).foregroundStyle(Theme.rule).multilineTextAlignment(.trailing)
            } label: {
                Text(label).font(.barlow(.body)).foregroundStyle(.secondary)
            }
            if let hint { Text(hint).font(.barlow(.caption)).foregroundStyle(.secondary) }
        }
        .listRowBackground(Theme.card)
    }
}

private struct AskToJoinView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let team: DiscoverTeam
    let players: [Player]
    let onDone: () async -> Void
    @State private var chosen: Set<String> = []
    @State private var message = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section(tr("Who wants to join?")) {
                    ForEach(players) { p in
                        PickRow(on: chosen.contains(p.id)) {
                            if chosen.contains(p.id) { chosen.remove(p.id) } else { chosen.insert(p.id) }
                        } label: {
                            KidDot(hex: p.color); Text(p.firstName); Text("· \(p.age)").foregroundStyle(.secondary)
                        }
                    }
                }
                Section {
                    TextField(tr("Experience, position, questions for the coach…"), text: $message, axis: .vertical).lineLimit(3...6)
                } header: { Text(tr("Note to the coach (optional)")) }
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle(tr("Ask to join"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Send")) { Task { await send() } }.disabled(chosen.isEmpty || busy)
                }
            }
            .onAppear { if players.count == 1 { chosen = [players[0].id] } }
        }
    }

    private func send() async {
        busy = true
        defer { busy = false }
        do {
            let body: JSONBody = ["playerIds": .array(chosen.map { .string($0) }), "message": .opt(message)]
            try await model.api.send("POST", "/teams/\(team.id)/join", body: body)
            await onDone()
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

/// A row you tap to pick or unpick, with a checkmark.
struct PickRow<Label: View>: View {
    let on: Bool
    let action: () -> Void
    @ViewBuilder let label: Label
    var body: some View {
        Button(action: action) {
            HStack {
                label
                Spacer()
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(on ? Theme.pitch : Color.secondary.opacity(0.5))
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// A team looking for subs in the next few days, with your family's offers.
private struct OpenSubRow: View {
    let request: SubRequest
    let players: [Player]
    let onOffer: () -> Void
    let onWithdraw: (SubOffer) -> Void
    var body: some View {
        let r = request
        VStack(alignment: .leading, spacing: 4) {
            Kicker([Sport.of(r.sport).label, r.ageGroup, r.gender.map(trv), trn(r.spots - r.filled, "1 spot", "{0} spots"), r.position].compactMap { $0 }.joined(separator: " · "), color: Theme.cone, size: 11)
            Text(r.teamName).font(Theme.display(19, relativeTo: .headline))
            Text("\(r.startsAt.formatted(.dateTime.locale(L10n.locale).weekday().month().day().hour().minute())) · \([r.locationName, r.city].compactMap { $0 }.joined(separator: ", "))")
                .font(.barlow(.caption)).foregroundStyle(.secondary)
            if let n = r.note { Text(n).font(.barlow(.callout)) }
            ForEach(r.offers.filter { $0.status != "withdrawn" }) { o in
                HStack {
                    Text(o.playerName).font(.barlow(.caption, .bold))
                    Text(o.status == "pending" ? tr("Offered, waiting for the team") : o.status == "accepted" ? tr("Subbing! It's on your schedule") : tr("Not needed this time"))
                        .font(.barlow(.caption)).foregroundStyle(o.status == "accepted" ? Theme.going : Theme.cone)
                    if o.status == "pending" { Button(tr("Withdraw")) { onWithdraw(o) }.font(.barlow(.caption, .bold)).buttonStyle(.borderless) }
                }
            }
            if r.canDecide {
                Text(tr("Your team · review offers on the game")).font(.barlow(.caption)).foregroundStyle(.secondary)
            } else {
                Button(tr("Offer to sub"), systemImage: "hand.raised", action: onOffer).buttonStyle(.bordered).font(.barlow(.caption, .bold))
            }
        }
        .padding(.vertical, 4)
        .listRowBackground(Theme.card)
    }
}

private struct OfferSubView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let request: SubRequest
    @State private var chosen: Set<String> = []
    @State private var message = ""
    @State private var error: String?
    private var players: [Player] { (model.household?.players ?? []).filter { p in !request.offers.contains { $0.playerId == p.id && $0.status != "withdrawn" } } }

    var body: some View {
        NavigationStack {
            Form {
                if model.user?.isGuardian == true {
                    Section(tr("Who can sub?")) {
                        ForEach(players) { p in
                            PickRow(on: chosen.contains(p.id)) { if chosen.contains(p.id) { chosen.remove(p.id) } else { chosen.insert(p.id) } } label: {
                                KidDot(hex: p.color); Text(p.firstName); Text("· \(p.age)").foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                TextField(tr("Note to the team (optional)"), text: $message, axis: .vertical)
                Section(footer: Text(tr("The team sees your player's name and age. If they accept, the game goes on your schedule with the address."))) {}
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle(tr("Offer to sub"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Offer")) {
                        Task {
                            do {
                                var body: JSONBody = ["message": .opt(message)]
                                if model.user?.isGuardian == true { body["playerIds"] = .array(chosen.map { .string($0) }) }
                                try await model.api.send("POST", "/subs/\(request.id)/offers", body: body)
                                dismiss()
                            } catch { self.error = error.localizedDescription }
                        }
                    }
                    .disabled(model.user?.isGuardian == true && chosen.isEmpty)
                }
            }
        }
    }
}
