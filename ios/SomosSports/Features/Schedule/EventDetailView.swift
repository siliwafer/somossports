import SwiftUI

struct EventDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let eventId: String

    @State private var event: EventDetail?
    @State private var travel = EventTravelData()
    @State private var error: String?
    @State private var attendance = false
    @State private var showEdit = false
    @State private var showRide = false
    @State private var cancelling: Bool? // true = weather
    @State private var cancelReason = ""
    @State private var confirmDelete = false

    var body: some View {
        Group {
            if let e = event {
                content(e)
            } else if let error {
                ContentUnavailableView(tr("Couldn't load event"), systemImage: "exclamationmark.triangle", description: Text(error))
            } else {
                ProgressView()
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .task(id: event?.id) { if let id = event?.id { await travel.load(model.api, eventId: id) } }
        .refreshable { await load() }
    }

    @ViewBuilder
    private func content(_ e: EventDetail) -> some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    // Kit stripe in the team colour.
                    VStack(spacing: 2) {
                        Rectangle().fill(Color(hex: e.teamColor)).frame(height: 7)
                        Rectangle().fill(Color(hex: e.teamColor).opacity(0.35)).frame(height: 3)
                    }
                    .padding(.horizontal, -20).padding(.top, -12)
                    HStack(spacing: 8) {
                        Kicker(e.type.label(for: e.sport), color: e.type == .game || e.type == .tournament ? Theme.cone : .secondary)
                        Kicker(e.teamName)
                    }
                    Text(e.displayTitle.replacingOccurrences(of: tr("CANCELLED") + ": ", with: ""))
                        .font(Theme.display(30, relativeTo: .title))
                        .strikethrough(e.isCancelled)
                    if e.isCancelled {
                        Label(e.cancelReason.map { tr("Cancelled: {0}", $0) } ?? tr("Cancelled"), systemImage: "xmark.octagon.fill")
                            .foregroundStyle(Theme.out).font(.barlow(.subheadline, .semibold))
                    }
                }
                .padding(.vertical, 4)
                LabeledContent(tr("When")) {
                    Text("\(e.startsAt.formatted(.dateTime.locale(L10n.locale).weekday().month().day().hour().minute())) – \(e.endsAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))")
                }
                if let arrive = e.arriveAt {
                    LabeledContent(tr("Arrive by"), value: arrive.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))
                }
                if e.locationName != nil || e.address != nil {
                    Button {
                        if let s = e.mapsUrl, let url = URL(string: s) { openURL(url) }
                    } label: {
                        LabeledContent {
                            VStack(alignment: .trailing) {
                                Text(e.locationName ?? "")
                                if let a = e.address { Text(a).font(.barlow(.caption)).foregroundStyle(.secondary) }
                            }
                        } label: {
                            Label(tr("Where"), systemImage: "map")
                        }
                    }
                }
                if let notes = e.notes {
                    Label(notes, systemImage: "note.text").foregroundStyle(Theme.maybe)
                }
                ForEach(e.conflicts, id: \.eventId) { c in
                    Label(tr("Overlaps with {0}", c.displayTitle), systemImage: "exclamationmark.triangle.fill")
                        .font(.barlow(.subheadline)).foregroundStyle(Theme.maybe)
                }
            }

            if e.type == .game || e.type == .tournament { GameScoreSection(eventId: e.id) }
            EventTravelSections(event: e, data: travel)
            EventExtrasSections(event: e)

            if !e.players.isEmpty && !e.isCancelled && e.startsAt > .now {
                Section(tr("Your RSVP")) {
                    ForEach(e.players) { p in
                        HStack {
                            KidDot(hex: p.color)
                            Text(p.firstName).bold()
                            Spacer()
                            if p.canRsvp {
                                Picker(tr("RSVP for {0}", p.firstName), selection: Binding(
                                    get: { p.rsvp },
                                    set: { s in if let s { Task { await rsvp(p.id, s) } } }
                                )) {
                                    Text("—").tag(RsvpStatus?.none)
                                    ForEach(RsvpStatus.allCases, id: \.self) { Text($0.label).tag(RsvpStatus?.some($0)) }
                                }
                                .pickerStyle(.segmented)
                                .frame(maxWidth: 230)
                            } else {
                                Text(p.rsvp?.label ?? tr("No reply")).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }

            Section {
                ForEach(e.rsvps) { r in
                    HStack {
                        Text("\(r.firstName) \(r.lastName)")
                        if let note = r.note { Text("“\(note)”").font(.barlow(.caption)).foregroundStyle(.secondary).lineLimit(1) }
                        Spacer()
                        if attendance {
                            Button { Task { await mark(r.playerId, true) } } label: {
                                Image(systemName: r.present == true ? "checkmark.circle.fill" : "checkmark.circle")
                            }.tint(.green)
                            Button { Task { await mark(r.playerId, false) } } label: {
                                Image(systemName: r.present == false ? "xmark.circle.fill" : "xmark.circle")
                            }.tint(.red)
                        } else {
                            if let present = r.present {
                                Text(present ? tr("Attended") : tr("Absent")).font(.barlow(.caption, .bold)).foregroundStyle(present ? .green : .red)
                            }
                            Text(r.status?.label ?? "—").foregroundStyle(r.status?.color ?? .secondary).font(.barlow(.subheadline, .semibold))
                        }
                    }
                    .buttonStyle(.borderless)
                }
            } header: {
                HStack {
                    Text(tr("Who's coming"))
                    Spacer()
                    Text(tr("{0} going · {1} maybe · {2} out", e.counts.yes, e.counts.maybe, e.counts.no)).textCase(nil)
                }
            } footer: {
                if e.canManage {
                    Button(attendance ? tr("Done taking attendance") : tr("Take attendance")) { attendance.toggle() }
                        .font(.barlow(.subheadline, .semibold))
                }
            }

            Section {
                ForEach(e.rides) { ride in
                    RideRow(ride: ride, event: e) { updated in event = updated }
                }
                if e.rides.isEmpty { Text(tr("No one has offered a ride yet.")).foregroundStyle(.secondary) }
                if e.canDrive && !e.isCancelled && !e.rides.contains(where: \.isMine) {
                    Button(tr("I can drive"), systemImage: "car.fill") { showRide = true }
                }
            } header: {
                Label(tr("Rides"), systemImage: "car")
            }

            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ShareLink(item: e.shareText, subject: Text(e.displayTitle)) {
                    Label(tr("Share details"), systemImage: "square.and.arrow.up")
                }
            }
            if e.canManage {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu(tr("Manage"), systemImage: "ellipsis.circle") {
                        Button(tr("Edit"), systemImage: "pencil") { showEdit = true }
                        if e.isCancelled {
                            Button(tr("Restore event"), systemImage: "arrow.uturn.backward") { Task { await act { try await model.api.send("POST", "/events/\(eventId)/restore") } } }
                        } else {
                            // A league game is moved or called off by the league, except for weather.
                            if e.matchId == nil { Button(tr("Cancel event"), systemImage: "xmark.octagon") { cancelling = false } }
                            Button(tr("Weather cancellation"), systemImage: "cloud.bolt.rain") { cancelling = true }
                        }
                        if e.matchId == nil { Button(tr("Delete"), systemImage: "trash", role: .destructive) { confirmDelete = true } }
                    }
                }
            }
        }
        .sheet(isPresented: $showEdit, onDismiss: { Task { await load() } }) {
            EventFormView(teams: model.teams, existing: e)
        }
        .sheet(isPresented: $showRide) {
            OfferRideView(event: e) { updated in event = updated }
        }
        .alert(cancelling == true ? tr("Weather cancellation") : tr("Cancel event"), isPresented: Binding(get: { cancelling != nil }, set: { if !$0 { cancelling = nil } })) {
            TextField(tr("Note for families (optional)"), text: $cancelReason)
            Button(tr("Notify families"), role: .destructive) {
                let weather = cancelling == true
                Task {
                    await act {
                        try await model.api.send("POST", "/events/\(eventId)/cancel", body: ["reason": JSONValue.opt(cancelReason), "weather": .bool(weather)])
                    }
                }
            }
            Button(tr("Back"), role: .cancel) {}
        }
        .confirmationDialog(tr("Delete this event for everyone?"), isPresented: $confirmDelete, titleVisibility: .visible) {
            Button(tr("Delete"), role: .destructive) {
                Task {
                    do {
                        try await model.api.send("DELETE", "/events/\(eventId)")
                        dismiss()
                    } catch { self.error = error.userMessage }
                }
            }
        }
    }

    private func load() async {
        do {
            event = try await model.api.get("/events/\(eventId)")
            error = nil
        } catch {
            self.error = error.userMessage
        }
    }

    private func act(_ op: () async throws -> Void) async {
        do {
            try await op()
            await load()
        } catch {
            self.error = error.userMessage
        }
    }

    private func rsvp(_ playerId: String, _ s: RsvpStatus) async {
        do {
            event = try await model.api.send("PUT", "/events/\(eventId)/rsvps/\(playerId)", body: ["status": s.rawValue])
        } catch { self.error = error.userMessage }
    }

    private func mark(_ playerId: String, _ present: Bool) async {
        do {
            let body: JSONBody = ["marks": .array([.object(["playerId": .string(playerId), "present": .bool(present)])])]
            event = try await model.api.send("PUT", "/events/\(eventId)/attendance", body: body)
        } catch { self.error = error.userMessage }
    }
}

struct RideRow: View {
    @Environment(AppModel.self) private var model
    let ride: Ride
    let event: EventDetail
    var onUpdate: (EventDetail) -> Void

    private var direction: String {
        switch ride.direction { case "to": tr("There"); case "from": tr("Home"); default: tr("There & back") }
    }
    private var joinable: [EventPlayer] {
        event.players.filter { p in p.canRsvp && !ride.passengers.contains { $0.playerId == p.id } }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(ride.driverName).bold()
                Text(tr("· {0} · {1} of {2} free", direction, ride.seatsLeft, ride.seats)).foregroundStyle(.secondary).font(.barlow(.subheadline))
                Spacer()
                if ride.isMine {
                    Button(tr("Can't drive"), role: .destructive) { run { try await model.api.send("DELETE", "/rides/\(ride.id)") } }
                        .font(.barlow(.caption, .bold))
                }
            }
            if let note = ride.note { Text(note).font(.barlow(.caption)).foregroundStyle(.secondary) }
            HStack {
                ForEach(ride.passengers, id: \.playerId) { p in
                    Text(p.firstName).font(.barlow(.caption, .semibold))
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(.quaternary, in: .capsule)
                }
                Spacer()
                if !ride.isMine && ride.seatsLeft > 0 && !joinable.isEmpty {
                    Menu(tr("Book seat")) {
                        ForEach(joinable) { p in
                            Button(p.firstName) { run { try await model.api.send("POST", "/rides/\(ride.id)/passengers", body: ["playerId": p.id]) } }
                        }
                    }
                    .font(.barlow(.caption, .bold))
                }
            }
        }
        .buttonStyle(.borderless)
    }

    private func run(_ op: @escaping () async throws -> EventDetail) {
        Task { if let e = try? await op() { onUpdate(e) } }
    }
}

struct OfferRideView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let event: EventDetail
    var onUpdate: (EventDetail) -> Void
    @State private var direction = "both"
    @State private var seats = 3
    @State private var note = ""
    @State private var taking: Set<String> = []
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Picker(tr("Direction"), selection: $direction) {
                    Text(tr("There & back")).tag("both")
                    Text(tr("There only")).tag("to")
                    Text(tr("Home only")).tag("from")
                }
                Stepper(tr("Free seats: {0}", seats), value: $seats, in: 1...12)
                TextField(tr("Note, e.g. leaving from school at 4:15"), text: $note)
                if !event.players.isEmpty {
                    Section(tr("Already taking")) {
                        ForEach(event.players) { p in
                            Toggle(p.firstName, isOn: Binding(get: { taking.contains(p.id) }, set: { if $0 { taking.insert(p.id) } else { taking.remove(p.id) } }))
                        }
                    }
                }
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("Offer a ride"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Offer")) {
                        Task {
                            do {
                                let body: JSONBody = ["direction": .string(direction), "seats": .int(seats), "note": .opt(note), "playerIds": .array(taking.map { .string($0) })]
                                let e: EventDetail = try await model.api.send("POST", "/events/\(event.id)/rides", body: body)
                                onUpdate(e)
                                dismiss()
                            } catch { self.error = error.userMessage }
                        }
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

extension EventDetail {
    /// Plain-text details for a message: what, when, where, and the map link.
    var shareText: String {
        let time = Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)
        var lines = [displayTitle.replacingOccurrences(of: tr("CANCELLED") + ": ", with: "")]
        if isCancelled { lines.append(cancelReason.map { tr("Cancelled: {0}", $0) } ?? tr("Cancelled")) }
        lines.append("\(startsAt.formatted(.dateTime.locale(L10n.locale).weekday().month().day().hour().minute())) – \(endsAt.formatted(time))")
        if let arriveAt { lines.append(tr("Arrive by {0}", arriveAt.formatted(time))) }
        let place = [locationName, address].compactMap { $0 }.joined(separator: ", ")
        if !place.isEmpty { lines.append(place) }
        if let mapsUrl { lines.append(mapsUrl) }
        if let notes { lines.append(notes) }
        return lines.joined(separator: "\n")
    }
}
