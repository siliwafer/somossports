import SwiftUI

/// Game video, subs and refs on an event page. Loads its own data.
struct EventExtrasSections: View {
    @Environment(AppModel.self) private var model
    let event: EventDetail
    @State private var subs: [SubRequest] = []
    @State private var refs: [EventRef] = []
    @State private var available: [RefProfile] = []
    @State private var asking = false
    @State private var subPool: [AvailableSub]?
    @State private var asked: Set<String> = []
    @State private var pickingRef = false
    @State private var error: String?

    private var upcoming: Bool { event.endsAt > .now && !event.isCancelled }

    var body: some View {
        Section {
            NavigationLink { GameVideoView(eventId: event.id).paper() } label: {
                Label {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(tr("Game video")).font(.barlow(.body, .semibold))
                        Text(tr("Watch live, recordings, moments and clips")).font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                } icon: { Image(systemName: "video.fill").foregroundStyle(Theme.pitch) }
            }
            .listRowBackground(Theme.card)
            // The video row is always here, so it starts the loading and holds the sheets.
            .task { await load() }
            .sheet(isPresented: $asking, onDismiss: { Task { await load() } }) { AskSubsView(eventId: event.id) }
            .sheet(isPresented: $pickingRef, onDismiss: { Task { await load() } }) { PickRefView(event: event) }
        }

        if !subs.isEmpty || (event.canManage && upcoming && event.asSub != true) {
            Section {
                ForEach(subs) { r in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(tr("{0}/{1} filled", r.filled, r.spots)).font(.barlow(.body, .semibold))
                            if let p = r.position { Text("· \(p)").font(.barlow(.subheadline)) }
                            Spacer()
                            Kicker(r.status, color: r.status == "open" ? Theme.maybe : Theme.going, size: 11)
                        }
                        if let n = r.note { Text(n).font(.barlow(.caption)).foregroundStyle(.secondary) }
                        ForEach(r.offers) { o in
                            VStack(alignment: .leading, spacing: 4) {
                                Text("\(o.playerName) · \(o.age)").font(.barlow(.subheadline, .semibold))
                                Text(tr("Offered by {0}{1}", o.offeredBy ?? tr("a family"), o.message.map { ": “\($0)”" } ?? "")).font(.barlow(.caption)).foregroundStyle(.secondary)
                                if o.status == "pending" && r.canDecide {
                                    HStack {
                                        Button(tr("Accept")) { act { try await model.api.send("POST", "/subs/offers/\(o.id)", body: ["action": "accept"]) } }.buttonStyle(.borderedProminent)
                                        Button(tr("Decline")) { act { try await model.api.send("POST", "/subs/offers/\(o.id)", body: ["action": "decline"]) } }.buttonStyle(.bordered)
                                    }
                                    .font(.barlow(.caption, .bold))
                                } else {
                                    HStack {
                                        Kicker(trv(o.status), color: o.status == "accepted" ? Theme.going : .secondary, size: 11)
                                        if o.status == "accepted" && r.canDecide {
                                            Button(tr("Remove"), role: .destructive) { act { try await model.api.send("POST", "/subs/offers/\(o.id)", body: ["action": "remove"]) } }.font(.barlow(.caption, .bold))
                                        }
                                    }
                                }
                            }
                            .padding(.leading, 8)
                        }
                        if event.canManage && r.status == "open" {
                            if let pool = subPool {
                                ForEach(pool) { a in
                                    HStack {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text("\(a.name) · \(a.age)").font(.barlow(.subheadline, .semibold))
                                            Text([a.positions, a.city].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                                        }
                                        Spacer()
                                        if asked.contains(a.userId) { Text(tr("Asked")).font(.barlow(.caption, .bold)).foregroundStyle(.secondary) }
                                        else { Button(tr("Ask")) { invite(r.id, a.userId) }.buttonStyle(.bordered).font(.barlow(.caption, .bold)) }
                                    }
                                    .padding(.leading, 8)
                                }
                                if pool.isEmpty { Text(tr("Nobody has said they're available for this sport yet.")).font(.barlow(.caption)).foregroundStyle(.secondary) }
                            } else {
                                Button(tr("Players available to sub nearby")) { Task { subPool = try? await model.api.get("/teams/\(event.teamId)/available-subs") } }
                                    .font(.barlow(.caption, .bold)).buttonStyle(.borderless)
                            }
                        }
                        if event.canManage && r.status != "cancelled" {
                            Button(tr("Stop looking"), role: .destructive) { act { try await model.api.send("DELETE", "/subs/\(r.id)") } }.font(.barlow(.caption, .bold)).buttonStyle(.borderless)
                        }
                    }
                    .listRowBackground(Theme.card)
                }
                if event.canManage && upcoming {
                    Button(tr("Ask for subs"), systemImage: "hand.raised") { asking = true }.listRowBackground(Theme.card)
                }
            } header: { SectionHeading(tr("Subs")) }
        }

        if !refs.isEmpty || event.canManage {
            Section {
                ForEach(refs) { r in
                    HStack {
                        Text(r.name).font(.barlow(.body, .semibold))
                        Text(trv(r.role)).font(.barlow(.caption)).foregroundStyle(.secondary)
                        Spacer()
                        Kicker(r.status == "requested" ? tr("Asked") : tr("Confirmed"), color: r.status == "requested" ? Theme.maybe : Theme.going, size: 11)
                    }
                    .swipeActions { if event.canManage && event.matchId == nil { Button(tr("Remove"), role: .destructive) { act { try await model.api.send("DELETE", "/refs/assignments/\(r.id)") } } } }
                    .listRowBackground(Theme.card)
                }
                if refs.isEmpty { Text(tr("No refs on this game yet.")).font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card) }
                if event.matchId != nil {
                    Text(tr("The league assigns refs for this game.")).font(.barlow(.caption)).foregroundStyle(.secondary).listRowBackground(Theme.card)
                } else if event.canManage && upcoming {
                    Button(tr("Request a ref"), systemImage: "person.badge.plus") { pickingRef = true }.listRowBackground(Theme.card)
                }
            } header: { SectionHeading(tr("Refs")) }
        }
        if let error { ErrorBanner(message: error).listRowBackground(Color.clear) }


    }

    private func load() async {
        do {
            async let s: [SubRequest] = model.api.get("/events/\(event.id)/subs")
            async let r: [EventRef] = model.api.get("/events/\(event.id)/refs")
            (subs, refs) = try await (s, r)
        } catch is CancellationError {
        } catch let e as URLError where e.code == .cancelled {
        } catch { self.error = error.userMessage }
    }
    private func act(_ op: @escaping () async throws -> Void) {
        Task { do { try await op(); error = nil; await load() } catch { self.error = error.userMessage } }
    }

    private func invite(_ requestId: String, _ userId: String) {
        act {
            try await model.api.send("POST", "/subs/\(requestId)/invite", body: ["userId": userId])
            asked.insert(userId)
        }
    }
}

private struct AskSubsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let eventId: String
    @State private var spots = 1
    @State private var position = ""
    @State private var note = ""
    @State private var error: String?
    var body: some View {
        NavigationStack {
            Form {
                Stepper(tr("Players needed: {0}", spots), value: $spots, in: 1...20)
                TextField(tr("Position (optional)"), text: $position)
                TextField(tr("Ages, experience, what to bring"), text: $note, axis: .vertical)
                Section(footer: Text(tr("Families nearby see it on Find a team for the next week: the time, town and venue name. They get the address once you accept them."))) {}
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle(tr("Ask for subs"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Post")) {
                        Task {
                            do {
                                try await model.api.send("POST", "/events/\(eventId)/subs", body: ["spots": .int(spots), "position": .opt(position), "note": .opt(note)] as JSONBody)
                                dismiss()
                            } catch { self.error = error.userMessage }
                        }
                    }
                }
            }
        }
    }
}

private struct PickRefView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let event: EventDetail
    @State private var refs: [RefProfile] = []
    @State private var error: String?
    var body: some View {
        NavigationStack {
            List {
                ForEach(refs) { r in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(r.name).font(.barlow(.body, .semibold))
                            Text([r.city, r.sports.map { Sport.of($0).label }.joined(separator: ", ")].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button(tr("Ask")) {
                            Task {
                                do {
                                    var body: JSONBody = ["refUserId": .string(r.userId), "mode": .string("request")]
                                    if let m = event.matchId { body["matchId"] = .string(m) } else { body["eventId"] = .string(event.id) }
                                    try await model.api.send("POST", "/refs/assignments", body: body)
                                    dismiss()
                                } catch { self.error = error.userMessage }
                            }
                        }
                        .buttonStyle(.bordered)
                    }
                }
                if refs.isEmpty { Text(tr("No refs for this sport have a profile yet.")).foregroundStyle(.secondary) }
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle(tr("Request a ref"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(tr("Close")) { dismiss() } } }
            .task { refs = (try? await model.api.get("/refs?sport=\(event.sport)")) ?? [] }
        }
    }
}
