import SwiftUI
import PhotosUI
import QuickLook

// MARK: - Private player profile

/// Contact, school, graduation, GPA and photo. Private: only the player, their family,
/// and the coaches of teams they pick here can see it.
struct PlayerProfileView: View {
    @Environment(AppModel.self) private var model
    let playerId: String
    @State private var p: PlayerProfile?
    @State private var email = ""
    @State private var phone = ""
    @State private var school = ""
    @State private var grad = Date.now
    @State private var hasGrad = false
    @State private var gpa = ""
    @State private var shared: Set<String> = []
    @State private var photoItem: PhotosPickerItem?
    @State private var error: String?
    @State private var saved = false
    @State private var busy = false

    var body: some View {
        Form {
            if let p {
                Section {
                    HStack(spacing: 14) {
                        ProfilePhoto(url: p.photoUrl, initials: "\(p.firstName.prefix(1))\(p.lastName.prefix(1))", size: 72)
                        if p.canEdit {
                            VStack(alignment: .leading, spacing: 8) {
                                PhotosPicker(p.photoUrl == nil ? "Add a photo" : "Change photo", selection: $photoItem, matching: .images)
                                if p.photoUrl != nil {
                                    Button("Remove photo", role: .destructive) { Task { await removePhoto() } }
                                }
                            }
                            .font(.barlow(.subheadline, .semibold))
                        }
                    }
                } footer: {
                    Label("Private. Only you, your family, and the coaches of teams you pick below can see this.", systemImage: "lock.fill")
                }
                Section("Contact") {
                    LabeledContent("Email") { TextField("name@example.com", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never).textContentType(.emailAddress).multilineTextAlignment(.trailing) }
                    LabeledContent("Phone") { TextField("Phone", text: $phone).keyboardType(.phonePad).textContentType(.telephoneNumber).multilineTextAlignment(.trailing) }
                }
                .disabled(!p.canEdit)
                Section("School") {
                    LabeledContent("School") { TextField("School", text: $school).multilineTextAlignment(.trailing) }
                    Toggle("Graduation date", isOn: $hasGrad)
                    if hasGrad {
                        DatePicker("Graduates", selection: $grad, displayedComponents: .date)
                    }
                    LabeledContent("GPA") { TextField("3.50", text: $gpa).keyboardType(.decimalPad).multilineTextAlignment(.trailing) }
                }
                .disabled(!p.canEdit)
                if !p.teams.isEmpty {
                    Section {
                        ForEach(p.teams) { t in
                            Toggle(isOn: Binding(get: { shared.contains(t.id) }, set: { on in if on { shared.insert(t.id) } else { shared.remove(t.id) } })) {
                                HStack { KidDot(hex: t.color); Text(t.name) }
                            }
                            .disabled(!p.canEdit)
                        }
                    } header: { Text("Share with") } footer: {
                        Text("Shared teams' coaches and managers see these details and can include them on roster sheets. Teammates and other families never do.")
                    }
                }
                ErrorBanner(message: error)
                if p.canEdit {
                    Button(saved ? "Saved" : "Save details") { Task { await save() } }.disabled(busy)
                }
            } else if let error {
                ErrorBanner(message: error)
            } else {
                ProgressView()
            }
        }
        .navigationTitle("Private details")
        .task { await load() }
        .onChange(of: photoItem) { _, item in if let item { Task { await upload(item) } } }
    }

    private func fill(_ x: PlayerProfile) {
        p = x
        email = x.email ?? ""
        phone = x.phone ?? ""
        school = x.school ?? ""
        gpa = x.gpa.map { String(format: "%.2f", $0) } ?? ""
        shared = Set(x.teams.filter(\.shared).map(\.id))
        if let g = x.gradDate, let d = Self.day.date(from: g.count == 7 ? "\(g)-01" : g) { grad = d; hasGrad = true } else { hasGrad = false }
    }

    private static let day: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f
    }()

    private func load() async {
        do { fill(try await model.api.get("/players/\(playerId)/profile")) } catch { self.error = error.localizedDescription }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        error = nil
        let body: JSONBody = [
            "email": .opt(email), "phone": .opt(phone), "school": .opt(school),
            "gradDate": hasGrad ? .string(Self.day.string(from: grad)) : .null,
            "gpa": gpa.isEmpty ? .null : .string(gpa.replacingOccurrences(of: ",", with: ".")),
            "sharedTeamIds": .array(shared.map { .string($0) })
        ]
        do {
            fill(try await model.api.send("PATCH", "/players/\(playerId)/profile", body: body))
            saved = true
            try? await Task.sleep(for: .seconds(2))
            saved = false
        } catch { self.error = error.localizedDescription }
    }

    /// Shrinks to 512px on the longest side and sends a JPEG.
    private func upload(_ item: PhotosPickerItem) async {
        do {
            guard let data = try await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return }
            let scale = min(1, 512 / max(image.size.width, image.size.height))
            let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
            let resized = UIGraphicsImageRenderer(size: size).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
            guard let jpeg = resized.jpegData(compressionQuality: 0.82) else { return }
            fill(try await model.api.send("PUT", "/players/\(playerId)/photo", body: ["photo": JSONValue.string(jpeg.base64EncodedString())]))
        } catch { self.error = error.localizedDescription }
        photoItem = nil
    }

    private func removePhoto() async {
        do { fill(try await model.api.send("DELETE", "/players/\(playerId)/photo", body: nil)) } catch { self.error = error.localizedDescription }
    }
}

struct ProfilePhoto: View {
    @Environment(AppModel.self) private var model
    let url: String?
    let initials: String
    var size: CGFloat = 36

    var body: some View {
        Group {
            if let url, let u = model.absolute(url) {
                AsyncImage(url: u) { img in img.resizable().scaledToFill() } placeholder: { Theme.line }
            } else {
                Text(initials).font(Theme.display(size * 0.38)).foregroundStyle(.secondary)
            }
        }
        .frame(width: size, height: size)
        .background(Theme.line.opacity(0.5))
        .clipShape(.circle)
    }
}

// MARK: - Team: player details and roster PDF (staff)

struct RosterToolsSection: View {
    @Environment(AppModel.self) private var model
    let teamId: String
    @State private var rows: [RosterProfile] = []
    @State private var showPdf = false

    var body: some View {
        Section {
            NavigationLink {
                RosterDetailsView(rows: rows).paper()
            } label: {
                Label("Player details · \(rows.filter(\.shared).count) of \(rows.count) shared", systemImage: "lock.fill")
            }
            Button("Roster PDF", systemImage: "doc.richtext") { showPdf = true }
        } header: { SectionHeading("Roster sheet") } footer: {
            Text("Players and parents choose whether to share contact, school, graduation, GPA and photo with this team. Only coaches and managers see them.")
        }
        .listRowBackground(Theme.card)
        .task(id: teamId) { rows = (try? await model.api.get("/teams/\(teamId)/profiles")) ?? [] }
        .sheet(isPresented: $showPdf) { RosterPdfView(teamId: teamId, sharedCount: rows.filter(\.shared).count) }
    }
}

private struct RosterDetailsView: View {
    let rows: [RosterProfile]
    var body: some View {
        List(rows) { r in
            HStack(alignment: .top, spacing: 12) {
                Text(r.jersey ?? "").font(Theme.display(20)).frame(width: 30, alignment: .leading)
                ProfilePhoto(url: r.photoUrl, initials: "\(r.firstName.prefix(1))\(r.lastName.prefix(1))")
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(r.firstName) \(r.lastName)").font(.barlow(.body, .semibold))
                    if r.shared {
                        let line = [r.school, r.gradDate.map { "Class of \($0.prefix(4))" }, r.gpa.map { String(format: "%.2f GPA", $0) }].compactMap { $0 }.joined(separator: " · ")
                        if !line.isEmpty { Text(line).font(.barlow(.caption)) }
                        if let e = r.email, let u = URL(string: "mailto:\(e)") { Link(e, destination: u).font(.barlow(.caption)) }
                        if let ph = r.phone, let u = URL(string: "tel:\(ph.filter { $0.isNumber || $0 == "+" })") { Link(ph, destination: u).font(.barlow(.caption)) }
                    } else {
                        Text("Not shared with the team").font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                }
            }
            .listRowBackground(Theme.card)
        }
        .scrollContentBackground(.hidden)
        .navigationTitle("Player details")
    }
}

private struct RosterPdfView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let teamId: String
    let sharedCount: Int
    @State private var fields: Set<String> = ["position"]
    @State private var note = ""
    @State private var file: URL?
    @State private var preview: URL?
    @State private var busy = false
    @State private var error: String?
    private let all: [(String, String)] = [("position", "Position"), ("photo", "Photo"), ("birthdate", "Birthday"), ("school", "School"), ("grad", "Graduation"), ("gpa", "GPA"), ("email", "Email"), ("phone", "Phone")]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Jersey and name", value: "Always")
                    ForEach(all, id: \.0) { k, label in
                        Toggle(label, isOn: Binding(get: { fields.contains(k) }, set: { on in if on { fields.insert(k) } else { fields.remove(k) } }))
                    }
                } header: { Text("Include") } footer: {
                    if fields.contains(where: { !["position", "birthdate"].contains($0) }) {
                        Text("Private details print only for the \(sharedCount) player\(sharedCount == 1 ? "" : "s") who shared them with the team.")
                    }
                }
                Section("Note at the top") { TextField("For the scorer's table at the Surf Cup", text: $note) }
                ErrorBanner(message: error)
                Section {
                    Button(busy ? "Making the PDF…" : "Preview") { Task { if await make() { preview = file } } }.disabled(busy)
                    if let file { ShareLink("Share or print", item: file) }
                }
            }
            .navigationTitle("Roster PDF")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .quickLookPreview($preview)
            .onChange(of: fields) { file = nil }
            .onChange(of: note) { file = nil }
        }
    }

    private func make() async -> Bool {
        busy = true
        defer { busy = false }
        do {
            let order = all.map(\.0).filter { fields.contains($0) }
            let q = note.isEmpty ? "" : "&note=\(note.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")"
            let data = try await model.api.data("/teams/\(teamId)/roster-pdf?fields=\(order.joined(separator: ","))\(q)")
            let url = FileManager.default.temporaryDirectory.appending(path: "Roster.pdf")
            try data.write(to: url)
            file = url
            error = nil
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
}

// MARK: - Trips

/// On a team page: upcoming trips, and "Plan a trip" for staff. Goes inside a List.
struct TeamTripsSection: View {
    @Environment(AppModel.self) private var model
    let teamId: String
    let staff: Bool
    let events: [TeamEvent]
    let mine: [String]
    @State private var trips: [Trip] = []
    @State private var editing: TripEditTarget?

    private var upcoming: [Trip] { trips.filter { $0.events.isEmpty || $0.events.contains { $0.startsAt > .now.addingTimeInterval(-3 * 86400) } } }

    var body: some View {
        Color.clear.frame(height: 0).listRowBackground(Color.clear)
            .task(id: teamId) { await load() }
        if staff || !upcoming.isEmpty {
            Section {
                ForEach(upcoming) { t in
                    NavigationLink {
                        ScrollView { TripCardView(trip: t, mine: mine) { editing = TripEditTarget(trip: t) }.padding() }.paper().navigationTitle(t.title)
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(t.title).font(.barlow(.body, .semibold))
                            Text([t.hotel?.name, t.flights.isEmpty ? nil : "\(t.flights.count) flight\(t.flights.count == 1 ? "" : "s")", t.rooms.isEmpty ? nil : "\(t.rooms.count) rooms"].compactMap { $0 }.joined(separator: " · "))
                                .font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                }
                if upcoming.isEmpty { Text("Going somewhere overnight? Post the hotel, who's rooming together, flights and chaperones.").font(.barlow(.callout)).foregroundStyle(.secondary) }
                if staff { Button("Plan a trip", systemImage: "plus") { editing = TripEditTarget(trip: nil) } }
            } header: { SectionHeading("Travel") }
            .listRowBackground(Theme.card)
            .sheet(item: $editing, onDismiss: { Task { await load() } }) { target in
                TripEditorView(teamId: teamId, trip: target.trip, events: events, eventId: nil) { _ in }
            }
        }
    }

    private func load() async { trips = (try? await model.api.get("/teams/\(teamId)/trips")) ?? [] }
}

struct TripEditTarget: Identifiable { let id = UUID(); let trip: Trip? }

struct TripCardView: View {
    let trip: Trip
    var mine: [String] = []
    var onEdit: (() -> Void)?

    private var myRoom: TripRoom? { trip.rooms.first { $0.playerIds.contains(where: mine.contains) } }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Kicker("Travel", color: Theme.cone)
                    Text(trip.title).font(Theme.display(24))
                }
                Spacer()
                if trip.canEdit, let onEdit { Button("Edit", systemImage: "pencil", action: onEdit).buttonStyle(.bordered).font(.barlow(.caption, .bold)) }
            }
            if let n = trip.notes { Text(n).font(.barlow(.callout)).padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Theme.line.opacity(0.4), in: .rect(cornerRadius: 6)) }

            if let h = trip.hotel {
                block("Hotel") {
                    Text(h.name ?? "Hotel").font(.barlow(.body, .semibold))
                    if let a = h.address, let u = URL(string: "https://maps.apple.com/?q=\(a.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")") { Link(a, destination: u).font(.barlow(.caption)) }
                    if let d = h.checkIn { Text("Check in \(d.formatted(.dateTime.weekday().month().day().hour().minute()))").font(.barlow(.caption)).foregroundStyle(.secondary) }
                    if let d = h.checkOut { Text("Check out \(d.formatted(.dateTime.weekday().month().day().hour().minute()))").font(.barlow(.caption)).foregroundStyle(.secondary) }
                    if let ph = h.phone, let u = URL(string: "tel:\(ph.filter { $0.isNumber || $0 == "+" })") { Link(ph, destination: u).font(.barlow(.caption)) }
                }
            }
            if !trip.flights.isEmpty {
                block("Flights") {
                    ForEach(trip.flights) { f in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text([f.airline, f.number].compactMap { $0 }.joined(separator: " ").ifEmpty("Flight")).font(.barlow(.body, .semibold))
                                Spacer()
                                Text("\(f.from ?? "?") → \(f.to ?? "?")").font(.barlow(.subheadline, .bold))
                            }
                            let when = [f.departsAt.map { "Departs \($0.formatted(.dateTime.weekday().month().day().hour().minute()))" }, f.arrivesAt.map { "arrives \($0.formatted(date: .omitted, time: .shortened))" }].compactMap { $0 }
                            if !when.isEmpty { Text(when.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary) }
                            Text(f.everyone ? "Whole team" : f.people.map(\.name).joined(separator: ", ").ifEmpty("No one assigned yet")).font(.barlow(.caption))
                            if let n = f.notes { Text(n).font(.barlow(.caption2)).foregroundStyle(.tertiary) }
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            if !trip.rooms.isEmpty {
                block("Rooms") {
                    if let r = myRoom { Label("Your player is in \(r.name)", systemImage: "bed.double.fill").font(.barlow(.caption, .bold)).foregroundStyle(Theme.pitch) }
                    ForEach(trip.rooms) { r in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(r.name).font(.barlow(.subheadline, .semibold))
                            if let c = r.chaperone { Text("Chaperone: \(c)").font(.barlow(.caption2)).foregroundStyle(.secondary) }
                            Text(r.people.map(\.name).joined(separator: ", ").ifEmpty("—")).font(.barlow(.caption))
                        }
                        .padding(8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.line.opacity(0.35), in: .rect(cornerRadius: 6))
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Theme.pitch, lineWidth: r.id == myRoom?.id ? 2 : 0))
                    }
                }
            }
            if !trip.chaperones.isEmpty {
                block("Chaperones") {
                    ForEach(trip.chaperones, id: \.self) { c in
                        HStack {
                            Text(c.name).font(.barlow(.subheadline, .semibold)) + Text(c.role.map { " · \($0)" } ?? "").font(.barlow(.caption))
                            Spacer()
                            if let ph = c.phone, let u = URL(string: "tel:\(ph.filter { $0.isNumber || $0 == "+" })") { Link(ph, destination: u).font(.barlow(.caption)) }
                        }
                    }
                }
            }
        }
    }

    private func block<C: View>(_ title: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Divider()
            Kicker(title, size: 13)
            content()
        }
    }
}

extension String {
    func ifEmpty(_ fallback: String) -> String { isEmpty ? fallback : self }
}

/// Create or edit a trip: events, hotel, flights, rooms, chaperones.
struct TripEditorView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let teamId: String
    let trip: Trip?
    let events: [TeamEvent]
    let eventId: String?
    var onSaved: (Trip?) -> Void

    @State private var title = ""
    @State private var notes = ""
    @State private var hotel = TripHotel()
    @State private var hasCheckIn = false
    @State private var hasCheckOut = false
    @State private var rooms: [TripRoom] = []
    @State private var flights: [TripFlight] = []
    @State private var chaperones: [TripChaperone] = []
    @State private var eventIds: Set<String> = []
    @State private var roster: [TripPerson] = []
    @State private var error: String?
    @State private var busy = false
    @State private var confirmDelete = false

    var body: some View {
        NavigationStack {
            Form {
                Section { TextField("Trip name, e.g. Surf Cup weekend", text: $title) }
                let pick = events.filter { $0.endsAt > .now.addingTimeInterval(-86400) || eventIds.contains($0.id) }
                if !pick.isEmpty {
                    Section("Events on this trip") {
                        ForEach(pick) { e in
                            Toggle(isOn: Binding(get: { eventIds.contains(e.id) }, set: { on in if on { eventIds.insert(e.id) } else { eventIds.remove(e.id) } })) {
                                VStack(alignment: .leading) {
                                    Text(e.opponent.map { "vs. \($0)" } ?? e.title ?? e.type.label).font(.barlow(.subheadline))
                                    Text(e.startsAt.formatted(.dateTime.weekday().month().day())).font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
                Section("Hotel") {
                    TextField("Name", text: bind(\.name))
                    TextField("Address", text: bind(\.address)).textContentType(.fullStreetAddress)
                    TextField("Phone", text: bind(\.phone)).keyboardType(.phonePad)
                    Toggle("Check-in time", isOn: $hasCheckIn)
                    if hasCheckIn { DatePicker("Check in", selection: Binding(get: { hotel.checkIn ?? .now }, set: { hotel.checkIn = $0 })) }
                    Toggle("Check-out time", isOn: $hasCheckOut)
                    if hasCheckOut { DatePicker("Check out", selection: Binding(get: { hotel.checkOut ?? .now }, set: { hotel.checkOut = $0 })) }
                }
                Section("Flights") {
                    ForEach($flights) { $f in
                        NavigationLink {
                            FlightForm(flight: $f, roster: roster).navigationTitle("Flight")
                        } label: {
                            VStack(alignment: .leading) {
                                Text([f.airline, f.number].compactMap { $0 }.joined(separator: " ").ifEmpty("New flight")).font(.barlow(.subheadline, .semibold))
                                Text("\(f.from ?? "?") → \(f.to ?? "?") · \(f.everyone ? "whole team" : "\(f.playerIds.count) players")").font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .onDelete { flights.remove(atOffsets: $0) }
                    Button("Add a flight", systemImage: "airplane") {
                        flights.append(TripFlight(id: UUID().uuidString.prefix(8).lowercased(), everyone: true, playerIds: [], people: []))
                    }
                }
                Section {
                    ForEach($rooms) { $r in
                        NavigationLink {
                            RoomForm(room: $r, roster: roster, taken: Set(rooms.filter { $0.id != r.id }.flatMap(\.playerIds))).navigationTitle(r.name)
                        } label: {
                            VStack(alignment: .leading) {
                                Text(r.name).font(.barlow(.subheadline, .semibold))
                                Text(r.playerIds.compactMap { id in roster.first { $0.playerId == id }?.name }.joined(separator: ", ").ifEmpty("No one yet")).font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .onDelete { rooms.remove(atOffsets: $0) }
                    Button("Add a room", systemImage: "bed.double") {
                        rooms.append(TripRoom(id: UUID().uuidString.prefix(8).lowercased(), name: "Room \(rooms.count + 1)", chaperone: nil, playerIds: [], people: []))
                    }
                } header: { Text("Rooms") } footer: {
                    let left = roster.count - Set(rooms.flatMap(\.playerIds)).count
                    if !rooms.isEmpty && left > 0 { Text("\(left) not in a room yet") }
                }
                Section("Chaperones") {
                    ForEach(chaperones.indices, id: \.self) { i in
                        VStack {
                            TextField("Name", text: $chaperones[i].name)
                            TextField("Phone", text: Binding(get: { chaperones[i].phone ?? "" }, set: { chaperones[i].phone = $0.isEmpty ? nil : $0 })).keyboardType(.phonePad)
                            TextField("Role, e.g. team parent", text: Binding(get: { chaperones[i].role ?? "" }, set: { chaperones[i].role = $0.isEmpty ? nil : $0 }))
                        }
                    }
                    .onDelete { chaperones.remove(atOffsets: $0) }
                    Button("Add a chaperone", systemImage: "person.badge.plus") { chaperones.append(TripChaperone(name: "")) }
                }
                Section("Notes for families") { TextField("Pack two uniforms. Curfew 10pm.", text: $notes, axis: .vertical) }
                ErrorBanner(message: error)
                if trip != nil {
                    Section { Button("Delete trip", role: .destructive) { confirmDelete = true } }
                }
            }
            .navigationTitle(trip == nil ? "Plan a trip" : "Edit trip")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(trip == nil ? "Post" : "Save") { Task { await save() } }.disabled(busy || title.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
            .confirmationDialog("Delete this trip? Families won't see the hotel, rooms or flights any more.", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete trip", role: .destructive) { Task { await remove() } }
            }
            .task { await prefill() }
        }
    }

    private func bind(_ key: WritableKeyPath<TripHotel, String?>) -> Binding<String> {
        Binding(get: { hotel[keyPath: key] ?? "" }, set: { hotel[keyPath: key] = $0.isEmpty ? nil : $0 })
    }

    private func prefill() async {
        if let t = trip {
            title = t.title
            notes = t.notes ?? ""
            hotel = t.hotel ?? TripHotel()
            hasCheckIn = hotel.checkIn != nil
            hasCheckOut = hotel.checkOut != nil
            rooms = t.rooms
            flights = t.flights
            chaperones = t.chaperones
            eventIds = Set(t.eventIds)
            roster = t.roster
        } else {
            if let eventId { eventIds = [eventId] }
            if let team: Team = try? await model.api.get("/teams/\(teamId)") {
                roster = team.roster.map { TripPerson(playerId: $0.playerId, name: "\($0.firstName) \($0.lastName)") }
            }
        }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        var h = hotel
        if !hasCheckIn { h.checkIn = nil }
        if !hasCheckOut { h.checkOut = nil }
        func d(_ x: Date?) -> JSONValue { x.map { .date($0) } ?? .null }
        let body: JSONBody = [
            "title": .string(title),
            "notes": .opt(notes),
            "hotel": .object(["name": .opt(h.name), "address": .opt(h.address), "phone": .opt(h.phone), "checkIn": d(h.checkIn), "checkOut": d(h.checkOut)]),
            "rooms": .array(rooms.map { .object(["id": .string($0.id), "name": .string($0.name), "chaperone": .opt($0.chaperone), "playerIds": .array($0.playerIds.map { .string($0) })]) }),
            "flights": .array(flights.map { f in .object(["id": .string(f.id), "airline": .opt(f.airline), "number": .opt(f.number), "from": .opt(f.from), "to": .opt(f.to), "departsAt": d(f.departsAt), "arrivesAt": d(f.arrivesAt), "notes": .opt(f.notes), "everyone": .bool(f.everyone), "playerIds": .array(f.playerIds.map { .string($0) })]) }),
            "chaperones": .array(chaperones.filter { !$0.name.isEmpty }.map { .object(["name": .string($0.name), "phone": .opt($0.phone), "role": .opt($0.role)]) }),
            "eventIds": .array(eventIds.map { .string($0) }),
            "notify": .bool(true)
        ]
        do {
            let saved: Trip = trip == nil
                ? try await model.api.send("POST", "/teams/\(teamId)/trips", body: body)
                : try await model.api.send("PATCH", "/trips/\(trip!.id)", body: body)
            onSaved(saved)
            dismiss()
        } catch { self.error = error.localizedDescription }
    }

    private func remove() async {
        guard let t = trip else { return }
        do {
            try await model.api.send("DELETE", "/trips/\(t.id)")
            onSaved(nil)
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

private struct FlightForm: View {
    @Binding var flight: TripFlight
    let roster: [TripPerson]
    var body: some View {
        Form {
            Section {
                TextField("Airline", text: text(\.airline))
                TextField("Flight number", text: text(\.number)).textInputAutocapitalization(.characters)
                TextField("From, e.g. SFO", text: text(\.from)).textInputAutocapitalization(.characters)
                TextField("To, e.g. SAN", text: text(\.to)).textInputAutocapitalization(.characters)
                DatePicker("Departs", selection: Binding(get: { flight.departsAt ?? .now }, set: { flight.departsAt = $0 }))
                DatePicker("Arrives", selection: Binding(get: { flight.arrivesAt ?? flight.departsAt ?? .now }, set: { flight.arrivesAt = $0 }))
                TextField("Notes, e.g. meet at gate B12", text: text(\.notes))
            }
            Section {
                Toggle("Whole team on this flight", isOn: $flight.everyone)
                if !flight.everyone {
                    ForEach(roster) { p in
                        Toggle(p.name, isOn: Binding(get: { flight.playerIds.contains(p.playerId) }, set: { on in
                            if on { flight.playerIds.append(p.playerId) } else { flight.playerIds.removeAll { $0 == p.playerId } }
                        }))
                    }
                }
            }
        }
    }
    private func text(_ key: WritableKeyPath<TripFlight, String?>) -> Binding<String> {
        Binding(get: { flight[keyPath: key] ?? "" }, set: { flight[keyPath: key] = $0.isEmpty ? nil : $0 })
    }
}

private struct RoomForm: View {
    @Binding var room: TripRoom
    let roster: [TripPerson]
    let taken: Set<String>
    var body: some View {
        Form {
            Section {
                TextField("Room", text: $room.name)
                TextField("Chaperone in the room (optional)", text: Binding(get: { room.chaperone ?? "" }, set: { room.chaperone = $0.isEmpty ? nil : $0 }))
            }
            Section("Players") {
                ForEach(roster.filter { !taken.contains($0.playerId) }) { p in
                    Toggle(p.name, isOn: Binding(get: { room.playerIds.contains(p.playerId) }, set: { on in
                        if on { room.playerIds.append(p.playerId) } else { room.playerIds.removeAll { $0 == p.playerId } }
                    }))
                }
            }
        }
    }
}

// MARK: - Event: trip and scouts

/// On an event: its trip (or "Plan a trip" for staff), and the scouts coming. Goes inside a List.
struct EventTravelSections: View {
    @Environment(AppModel.self) private var model
    let event: EventDetail
    @State private var trip: Trip?
    @State private var scouts: [Scout] = []
    @State private var canEditScouts = false
    @State private var editing: TripEditTarget?
    @State private var teamEvents: [TeamEvent] = []
    @State private var addingScout = false

    var body: some View {
        Group {
            if let trip {
                Section {
                    TripCardView(trip: trip, mine: event.players.map(\.id)) { Task { await edit() } }
                        .padding(.vertical, 6)
                }
                .listRowBackground(Theme.card)
            } else if event.canManage && !event.isCancelled && (event.travel == true || event.homeAway == "away" || event.type == .tournament || event.type == .expo) {
                Section {
                    Button("Plan a trip", systemImage: "airplane") { Task { await edit() } }
                } footer: { Text(event.travel == true ? "This one's a long way from home. Post the hotel, rooms, flights and chaperones." : "Traveling for this one? Post the hotel, rooms, flights and chaperones.") }
                .listRowBackground(Theme.card)
            }
            if !scouts.isEmpty || canEditScouts {
                Section {
                    ForEach(scouts) { s in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.name).font(.barlow(.body, .semibold)) + Text(s.title.map { " · \($0)" } ?? "").font(.barlow(.caption)).foregroundColor(.secondary)
                            if let o = s.organization { Text(o).font(.barlow(.subheadline)) }
                            if let e = s.email, let u = URL(string: "mailto:\(e)") { Link(e, destination: u).font(.barlow(.caption)) }
                            if let n = s.notes { Text(n).font(.barlow(.caption2)).foregroundStyle(.secondary) }
                        }
                        .swipeActions {
                            if canEditScouts { Button("Remove", role: .destructive) { Task { await removeScout(s) } } }
                        }
                    }
                    if scouts.isEmpty { Text("Know which colleges or clubs are sending someone? Add them so players know who's watching.").font(.barlow(.callout)).foregroundStyle(.secondary) }
                    if canEditScouts { Button("Add a scout", systemImage: "plus") { addingScout = true } }
                } header: { SectionHeading("Scouts coming\(scouts.isEmpty ? "" : " · \(scouts.count)")") }
                .listRowBackground(Theme.card)
            }
            // Always here, so the .task has a view to run on before anything else shows.
            Color.clear.frame(height: 0).listRowBackground(Color.clear)
                .task(id: event.id) { await load() }
        }
        .sheet(item: $editing) { target in
            TripEditorView(teamId: event.teamId, trip: target.trip, events: teamEvents, eventId: event.id) { saved in trip = saved }
        }
        .sheet(isPresented: $addingScout) { AddScoutView(eventId: event.id) { scouts = $0 } }
    }

    private func load() async {
        trip = (try? await model.api.get("/events/\(event.id)/trip", as: TripEnvelope.self))?.trip
        if let s: ScoutList = try? await model.api.get("/events/\(event.id)/scouts") {
            scouts = s.scouts
            canEditScouts = s.canEdit
        }
    }

    private func edit() async {
        teamEvents = (try? await model.api.get("/events?scope=team&scopeId=\(event.teamId)")) ?? []
        editing = TripEditTarget(trip: trip)
    }

    private func removeScout(_ s: Scout) async {
        try? await model.api.send("DELETE", "/scouts/\(s.id)")
        scouts.removeAll { $0.id == s.id }
    }
}

private struct AddScoutView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let eventId: String
    var onSaved: ([Scout]) -> Void
    @State private var name = ""
    @State private var organization = ""
    @State private var title = ""
    @State private var email = ""
    @State private var notes = ""
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                TextField("Name", text: $name)
                TextField("School or club", text: $organization)
                TextField("Title, e.g. assistant coach", text: $title)
                TextField("Email", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                TextField("Notes, e.g. looking at 2029 grads", text: $notes, axis: .vertical)
                ErrorBanner(message: error)
            }
            .navigationTitle("Add a scout")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        Task {
                            do {
                                let body: JSONBody = ["name": .string(name), "organization": .opt(organization), "title": .opt(title), "email": .opt(email), "notes": .opt(notes)]
                                let r: ScoutList = try await model.api.send("POST", "/events/\(eventId)/scouts", body: body)
                                onSaved(r.scouts)
                                dismiss()
                            } catch { self.error = error.localizedDescription }
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}
