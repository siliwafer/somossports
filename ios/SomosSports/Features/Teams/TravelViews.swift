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
    @State private var instagram = ""
    @State private var shared: Set<String> = []
    @State private var jerseys: [String: String] = [:]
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
                                PhotosPicker(p.photoUrl == nil ? tr("Add a photo") : tr("Change photo"), selection: $photoItem, matching: .images)
                                if p.photoUrl != nil {
                                    Button(tr("Remove photo"), role: .destructive) { Task { await removePhoto() } }
                                }
                            }
                            .font(.barlow(.subheadline, .semibold))
                        }
                    }
                } footer: {
                    Label(tr("Private. Only you, your family, and the coaches of teams you pick below can see this."), systemImage: "lock.fill")
                }
                Section(tr("Contact")) {
                    LabeledContent(tr("Email")) { TextField(tr("name@example.com"), text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never).textContentType(.emailAddress).multilineTextAlignment(.trailing) }
                    LabeledContent(tr("Phone")) { TextField(tr("Phone"), text: $phone).keyboardType(.phonePad).textContentType(.telephoneNumber).multilineTextAlignment(.trailing) }
                    LabeledContent(tr("Instagram (optional)")) { TextField("@username", text: $instagram).textInputAutocapitalization(.never).autocorrectionDisabled().multilineTextAlignment(.trailing) }
                }
                .disabled(!p.canEdit)
                Section(tr("School")) {
                    LabeledContent(tr("School")) { TextField(tr("School"), text: $school).multilineTextAlignment(.trailing) }
                    Toggle(tr("Graduation date"), isOn: $hasGrad)
                    if hasGrad {
                        DatePicker(tr("Graduates"), selection: $grad, displayedComponents: .date)
                    }
                    LabeledContent(tr("GPA")) { TextField("3.50", text: $gpa).keyboardType(.decimalPad).multilineTextAlignment(.trailing) }
                }
                .disabled(!p.canEdit)
                if !p.teams.isEmpty {
                    Section {
                        ForEach(p.teams) { t in
                            LabeledContent {
                                TextField("#", text: Binding(get: { jerseys[t.id] ?? "" }, set: { jerseys[t.id] = String($0.prefix(10)) }))
                                    .keyboardType(.numbersAndPunctuation).multilineTextAlignment(.trailing).frame(maxWidth: 80)
                            } label: {
                                HStack { KidDot(hex: t.color); Text(t.name) }
                            }
                        }
                    } header: { Text(tr("Jersey numbers")) } footer: {
                        Text(tr("Shown on each team’s roster. The coach can change it too."))
                    }
                    .disabled(!p.canEdit)
                    Section {
                        ForEach(p.teams) { t in
                            Toggle(isOn: Binding(get: { shared.contains(t.id) }, set: { on in if on { shared.insert(t.id) } else { shared.remove(t.id) } })) {
                                HStack { KidDot(hex: t.color); Text(t.name) }
                            }
                            .disabled(!p.canEdit)
                        }
                    } header: { Text(tr("Share with")) } footer: {
                        Text(tr("Shared teams' coaches and managers see these details and can include them on roster sheets. Teammates and other families never do."))
                    }
                }
                ErrorBanner(message: error)
                if p.canEdit {
                    Button(saved ? tr("Saved") : tr("Save details")) { Task { await save() } }.disabled(busy)
                }
                if p.canEdit && !p.teams.isEmpty { ShareLinksSection(playerId: playerId, firstName: p.firstName) }
            } else if let error {
                ErrorBanner(message: error)
            } else {
                ProgressView()
            }
        }
        .navigationTitle(tr("Private details"))
        .task { await load() }
        .onChange(of: photoItem) { _, item in if let item { Task { await upload(item) } } }
    }

    private func fill(_ x: PlayerProfile) {
        p = x
        email = x.email ?? ""
        phone = x.phone ?? ""
        school = x.school ?? ""
        gpa = x.gpa.map { String(format: "%.2f", $0) } ?? ""
        instagram = x.instagram.map { "@\($0)" } ?? ""
        shared = Set(x.teams.filter(\.shared).map(\.id))
        jerseys = Dictionary(uniqueKeysWithValues: x.teams.map { ($0.id, $0.jersey ?? "") })
        if let g = x.gradDate, let d = Self.day.date(from: g.count == 7 ? "\(g)-01" : g) { grad = d; hasGrad = true } else { hasGrad = false }
    }

    private static let day: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f
    }()

    private func load() async {
        do { fill(try await model.api.get("/players/\(playerId)/profile")) } catch { self.error = error.userMessage }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        error = nil
        let body: JSONBody = [
            "email": .opt(email), "phone": .opt(phone), "school": .opt(school), "instagram": .opt(instagram),
            "gradDate": hasGrad ? .string(Self.day.string(from: grad)) : .null,
            "gpa": gpa.isEmpty ? .null : .string(gpa.replacingOccurrences(of: ",", with: ".")),
            "sharedTeamIds": .array(shared.map { .string($0) }),
            "jerseys": .object(jerseys.mapValues { $0.trimmingCharacters(in: .whitespaces).isEmpty ? .null : .string($0.trimmingCharacters(in: .whitespaces)) })
        ]
        do {
            fill(try await model.api.send("PATCH", "/players/\(playerId)/profile", body: body))
            saved = true
            try? await Task.sleep(for: .seconds(2))
            saved = false
        } catch { self.error = error.userMessage }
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
        } catch { self.error = error.userMessage }
        photoItem = nil
    }

    private func removePhoto() async {
        do { fill(try await model.api.send("DELETE", "/players/\(playerId)/photo", body: nil)) } catch { self.error = error.userMessage }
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
                Label(tr("Player details · {0} of {1} shared", rows.filter(\.shared).count, rows.count), systemImage: "lock.fill")
            }
            Button(tr("Roster PDF"), systemImage: "doc.richtext") { showPdf = true }
        } header: { SectionHeading(tr("Roster sheet")) } footer: {
            Text(tr("Players and parents choose whether to share contact, school, graduation, GPA and photo with this team. Only coaches and managers see them."))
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
                        let line = [r.school, r.gradDate.map { tr("Class of {0}", $0.prefix(4)) }, r.gpa.map { String(format: "%.2f GPA", $0) }].compactMap { $0 }.joined(separator: " · ")
                        if !line.isEmpty { Text(line).font(.barlow(.caption)) }
                        if let e = r.email, let u = URL(string: "mailto:\(e)") { Link(e, destination: u).font(.barlow(.caption)) }
                        if let ph = r.phone, let u = URL(string: "tel:\(ph.filter { $0.isNumber || $0 == "+" })") { Link(ph, destination: u).font(.barlow(.caption)) }
                    } else {
                        Text(tr("Not shared with the team")).font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                }
            }
            .listRowBackground(Theme.card)
        }
        .scrollContentBackground(.hidden)
        .navigationTitle(tr("Player details"))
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
    private let all: [(String, String)] = [("position", tr("Position")), ("photo", tr("Photo")), ("birthdate", tr("Birthday")), ("school", tr("School")), ("grad", tr("Graduation")), ("gpa", "GPA"), ("email", tr("Email")), ("phone", tr("Phone"))]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent(tr("Jersey and name"), value: tr("Always"))
                    ForEach(all, id: \.0) { k, label in
                        Toggle(label, isOn: Binding(get: { fields.contains(k) }, set: { on in if on { fields.insert(k) } else { fields.remove(k) } }))
                    }
                } header: { Text(tr("Include")) } footer: {
                    if fields.contains(where: { !["position", "birthdate"].contains($0) }) {
                        Text(trn(sharedCount, "Private details print only for the 1 player who shared them with the team.", "Private details print only for the {0} players who shared them with the team."))
                    }
                }
                Section(tr("Note at the top")) { TextField(tr("For the scorer's table at the Surf Cup"), text: $note) }
                ErrorBanner(message: error)
                Section {
                    Button(busy ? tr("Making the PDF…") : tr("Preview")) { Task { if await make() { preview = file } } }.disabled(busy)
                    if let file { ShareLink(tr("Share or print"), item: file) }
                }
            }
            .navigationTitle(tr("Roster PDF"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(tr("Done")) { dismiss() } } }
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
            let url = FileManager.default.temporaryDirectory.appending(path: tr("Roster.pdf"))
            try data.write(to: url)
            file = url
            error = nil
            return true
        } catch {
            self.error = error.userMessage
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
                            Text([t.hotel?.name, t.flights.isEmpty ? nil : trn(t.flights.count, "1 flight", "{0} flights"), t.rooms.isEmpty ? nil : trn(t.rooms.count, "1 room", "{0} rooms")].compactMap { $0 }.joined(separator: " · "))
                                .font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                }
                if upcoming.isEmpty { Text(tr("Going somewhere overnight? Post the hotel, who's rooming together, flights and chaperones.")).font(.barlow(.callout)).foregroundStyle(.secondary) }
                if staff { Button(tr("Plan a trip"), systemImage: "plus") { editing = TripEditTarget(trip: nil) } }
            } header: { SectionHeading(tr("Travel")) }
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
    @Environment(AppModel.self) private var model
    let initial: Trip
    var mine: [String] = []
    var onEdit: (() -> Void)?
    @State private var live: Trip?
    @State private var error: String?
    @State private var asking = false
    @State private var charging = false
    @State private var amount = ""
    @State private var split = false
    private var trip: Trip { live?.id == initial.id ? live! : initial }
    private let stages: [(String, String)] = [("departed", tr("On the way")), ("landed", tr("Landed")), ("hotel", tr("At the hotel")), ("home", tr("Home"))]

    init(trip: Trip, mine: [String] = [], onEdit: (() -> Void)? = nil) {
        self.initial = trip; self.mine = mine; self.onEdit = onEdit
    }

    private var myRoom: TripRoom? { trip.rooms.first { $0.playerIds.contains(where: mine.contains) } }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Kicker(tr("Travel"), color: Theme.cone)
                    Text(trip.title).font(Theme.display(24))
                }
                Spacer()
                if trip.canEdit, let onEdit { Button(tr("Edit"), systemImage: "pencil", action: onEdit).buttonStyle(.bordered).font(.barlow(.caption, .bold)) }
            }
            if let n = trip.notes { Text(n).font(.barlow(.callout)).padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Theme.line.opacity(0.4), in: .rect(cornerRadius: 6)) }

            if let h = trip.hotel {
                block(tr("Hotel")) {
                    Text(h.name ?? tr("Hotel")).font(.barlow(.body, .semibold))
                    if let a = h.address, let u = URL(string: "https://maps.apple.com/?q=\(a.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")") { Link(a, destination: u).font(.barlow(.caption)) }
                    if let d = h.checkIn { Text(tr("Check in {0}", d.formatted(.dateTime.locale(L10n.locale).weekday().month().day().hour().minute()))).font(.barlow(.caption)).foregroundStyle(.secondary) }
                    if let d = h.checkOut { Text(tr("Check out {0}", d.formatted(.dateTime.locale(L10n.locale).weekday().month().day().hour().minute()))).font(.barlow(.caption)).foregroundStyle(.secondary) }
                    if let ph = h.phone, let u = URL(string: "tel:\(ph.filter { $0.isNumber || $0 == "+" })") { Link(ph, destination: u).font(.barlow(.caption)) }
                }
            }
            if !trip.flights.isEmpty {
                block(tr("Flights")) {
                    ForEach(trip.flights) { f in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text([f.airline, f.number].compactMap { $0 }.joined(separator: " ").ifEmpty(tr("Flight"))).font(.barlow(.body, .semibold))
                                Spacer()
                                Text("\(f.from ?? "?") → \(f.to ?? "?")").font(.barlow(.subheadline, .bold))
                            }
                            let when = [f.departsAt.map { tr("Departs {0}", $0.formatted(.dateTime.locale(L10n.locale).weekday().month().day().hour().minute())) }, f.arrivesAt.map { tr("arrives {0}", $0.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale))) }].compactMap { $0 }
                            if !when.isEmpty { Text(when.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary) }
                            Text(f.everyone ? tr("Whole team") : f.people.map(\.name).joined(separator: ", ").ifEmpty(tr("No one assigned yet"))).font(.barlow(.caption))
                            if let n = f.notes { Text(n).font(.barlow(.caption2)).foregroundStyle(.tertiary) }
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            if !trip.rooms.isEmpty {
                block(tr("Rooms")) {
                    if let r = myRoom { Label(tr("Your player is in {0}", r.name), systemImage: "bed.double.fill").font(.barlow(.caption, .bold)).foregroundStyle(Theme.pitch) }
                    ForEach(trip.rooms) { r in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(r.name).font(.barlow(.subheadline, .semibold))
                            if let c = r.chaperone { Text(tr("Chaperone: {0}", c)).font(.barlow(.caption2)).foregroundStyle(.secondary) }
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
                block(tr("Chaperones")) {
                    ForEach(trip.chaperones, id: \.self) { c in
                        HStack {
                            Text(c.name).font(.barlow(.subheadline, .semibold)) + Text(c.role.map { " · \($0)" } ?? "").font(.barlow(.caption))
                            Spacer()
                            if let ph = c.phone, let u = URL(string: "tel:\(ph.filter { $0.isNumber || $0 == "+" })") { Link(ph, destination: u).font(.barlow(.caption)) }
                        }
                    }
                }
            }
            if let error { Text(error).font(.barlow(.caption)).foregroundStyle(Theme.out) }
            if !trip.itinerary.isEmpty {
                block(tr("Weekend plan")) {
                    ForEach(Array(trip.itinerary.enumerated()), id: \.offset) { i, it in
                        if i == 0 || !Calendar.current.isDate(it.at, inSameDayAs: trip.itinerary[i - 1].at) {
                            Kicker(it.at.formatted(.dateTime.locale(L10n.locale).weekday(.wide).month().day()), size: 12).padding(.top, 4)
                        }
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Text(it.at.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale))).font(.barlow(.caption)).foregroundStyle(.secondary).frame(width: 64, alignment: .leading)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(it.title).font(.barlow(.subheadline, .semibold))
                                if let d = it.detail { Text(d).font(.barlow(.caption)).foregroundStyle(.secondary) }
                                if let leave = it.leaveAt, let m = it.driveMinutes {
                                    Text(tr("Leave the hotel by {0} · about {1} min drive", leave.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)), m)).font(.barlow(.caption, .bold)).foregroundStyle(Theme.cone)
                                }
                            }
                        }
                    }
                }
            }
            if !trip.travelers.isEmpty && (trip.canEdit || trip.checkins.contains { mine.contains($0.playerId) }) {
                block(tr("Check-in")) {
                    if trip.canEdit {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack { ForEach(stages, id: \.0) { s, label in Button(tr("Everyone: {0}", label.lowercased())) { act { try await model.api.send("POST", "/trips/\(trip.id)/checkins", body: ["stage": JSONValue.string(s)]) } }.buttonStyle(.bordered).font(.barlow(.caption, .bold)) } }
                        }
                        ForEach(trip.travelers) { p in
                            HStack(spacing: 6) {
                                Text(p.name).font(.barlow(.caption)).lineLimit(1)
                                Spacer()
                                ForEach(stages, id: \.0) { s, label in
                                    let on = has(p.playerId, s)
                                    Button { act {
                                        on ? try await model.api.send("DELETE", "/trips/\(trip.id)/checkins/\(p.playerId)/\(s)", body: nil)
                                           : try await model.api.send("POST", "/trips/\(trip.id)/checkins", body: ["stage": JSONValue.string(s), "playerIds": .array([.string(p.playerId)])])
                                    } } label: {
                                        Image(systemName: icon(s)).font(.system(size: 13)).foregroundStyle(on ? Theme.paper : .secondary)
                                            .frame(width: 28, height: 26).background(on ? Theme.pitch : Theme.line.opacity(0.5), in: .rect(cornerRadius: 6))
                                    }
                                    .buttonStyle(.plain).accessibilityLabel("\(p.name): \(label)")
                                }
                            }
                        }
                        Text(tr("Each player's parents get a notification as you tick them off.")).font(.barlow(.caption2)).foregroundStyle(.secondary)
                    } else {
                        ForEach(trip.travelers.filter { mine.contains($0.playerId) }) { p in
                            Text("\(p.name): \(stages.last { has(p.playerId, $0.0) }?.1 ?? tr("not checked in yet"))").font(.barlow(.subheadline))
                        }
                    }
                }
            }
            if !trip.checklist.isEmpty {
                block(tr("Packing list")) {
                    ForEach(trip.checklist) { c in
                        HStack {
                            Text(c.label).font(.barlow(.subheadline))
                            Spacer()
                            ForEach(c.mine, id: \.playerId) { m in
                                Button { act { try await model.api.send("POST", "/trips/\(trip.id)/checks", body: ["itemId": JSONValue.string(c.id), "playerId": .string(m.playerId), "checked": .bool(!m.checked)]) } } label: {
                                    Label(c.mine.count > 1 ? String(m.name.split(separator: " ").first ?? "") : tr("Packed"), systemImage: m.checked ? "checkmark.circle.fill" : "circle")
                                        .font(.barlow(.caption, .bold)).foregroundStyle(m.checked ? Theme.pitch : .secondary)
                                }
                                .buttonStyle(.plain)
                            }
                            if trip.canEdit { Text("\(c.done)/\(trip.travelers.count)").font(.barlow(.caption)).foregroundStyle(.secondary) }
                        }
                    }
                }
            }
            if trip.canEdit {
                block(tr("Costs")) {
                    if trip.chargeId != nil {
                        Text(tr("Families have been asked to pay. See who's paid under Dues and costs.")).font(.barlow(.caption)).foregroundStyle(.secondary)
                    } else if asking {
                        TextField(tr("Amount in dollars, e.g. 350"), text: $amount).keyboardType(.decimalPad).textFieldStyle(.roundedBorder)
                        Toggle(tr("That's the total. It's split between the families of the {0} travelers.", trip.travelers.count), isOn: $split).font(.barlow(.caption))
                        HStack {
                            Button(tr("Ask families")) {
                                guard let cents = moneyCents(amount), cents > 0 else { return }
                                // One tap: the form closes before the request so it can't be sent twice.
                                asking = false
                                charging = true
                                Task {
                                    do { live = try await model.api.send("POST", "/trips/\(trip.id)/charge", body: ["amountCents": JSONValue.int(cents), "split": .bool(split)]); error = nil } catch { self.error = error.userMessage }
                                    charging = false
                                }
                            }
                            .buttonStyle(.borderedProminent).disabled(amount.isEmpty)
                            Button(tr("Cancel")) { asking = false }
                        }
                    } else if charging {
                        ProgressView()
                    } else {
                        Button(tr("Request trip costs"), systemImage: "dollarsign.circle") { asking = true }.font(.barlow(.subheadline, .semibold))
                    }
                }
            }
        }
        // One list row with many controls: without this, a tap anywhere fires them all.
        .buttonStyle(.borderless)
    }

    private func has(_ player: String, _ stage: String) -> Bool { trip.checkins.contains { $0.playerId == player && $0.stage == stage } }
    private func icon(_ s: String) -> String { ["departed": "car.fill", "landed": "airplane.arrival", "hotel": "bed.double.fill", "home": "house.fill"][s] ?? "checkmark" }
    private func act(_ op: @escaping () async throws -> Trip) {
        Task { do { live = try await op(); error = nil } catch { self.error = error.userMessage } }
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
                Section { TextField(tr("Trip name, e.g. Surf Cup weekend"), text: $title) }
                let pick = events.filter { $0.endsAt > .now.addingTimeInterval(-86400) || eventIds.contains($0.id) }
                if !pick.isEmpty {
                    Section(tr("Events on this trip")) {
                        ForEach(pick) { e in
                            Toggle(isOn: Binding(get: { eventIds.contains(e.id) }, set: { on in if on { eventIds.insert(e.id) } else { eventIds.remove(e.id) } })) {
                                VStack(alignment: .leading) {
                                    Text(e.opponent.map { tr("vs. {0}", $0) } ?? e.title ?? e.type.label).font(.barlow(.subheadline))
                                    Text(e.startsAt.formatted(.dateTime.locale(L10n.locale).weekday().month().day())).font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
                Section(tr("Hotel")) {
                    TextField(tr("Name"), text: bind(\.name))
                    TextField(tr("Address"), text: bind(\.address)).textContentType(.fullStreetAddress)
                    TextField(tr("Phone"), text: bind(\.phone)).keyboardType(.phonePad)
                    Toggle(tr("Check-in time"), isOn: $hasCheckIn)
                    if hasCheckIn { DatePicker(tr("Check in"), selection: Binding(get: { hotel.checkIn ?? .now }, set: { hotel.checkIn = $0 })) }
                    Toggle(tr("Check-out time"), isOn: $hasCheckOut)
                    if hasCheckOut { DatePicker(tr("Check out"), selection: Binding(get: { hotel.checkOut ?? .now }, set: { hotel.checkOut = $0 })) }
                }
                Section(tr("Flights")) {
                    ForEach($flights) { $f in
                        NavigationLink {
                            FlightForm(flight: $f, roster: roster).navigationTitle(tr("Flight"))
                        } label: {
                            VStack(alignment: .leading) {
                                Text([f.airline, f.number].compactMap { $0 }.joined(separator: " ").ifEmpty(tr("New flight"))).font(.barlow(.subheadline, .semibold))
                                Text("\(f.from ?? "?") → \(f.to ?? "?") · \(f.everyone ? tr("whole team") : trn(f.playerIds.count, "1 player", "{0} players"))").font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .onDelete { flights.remove(atOffsets: $0) }
                    Button(tr("Add a flight"), systemImage: "airplane") {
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
                                Text(r.playerIds.compactMap { id in roster.first { $0.playerId == id }?.name }.joined(separator: ", ").ifEmpty(tr("No one yet"))).font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .onDelete { rooms.remove(atOffsets: $0) }
                    Button(tr("Add a room"), systemImage: "bed.double") {
                        rooms.append(TripRoom(id: UUID().uuidString.prefix(8).lowercased(), name: tr("Room {0}", rooms.count + 1), chaperone: nil, playerIds: [], people: []))
                    }
                } header: { Text(tr("Rooms")) } footer: {
                    let left = roster.count - Set(rooms.flatMap(\.playerIds)).count
                    if !rooms.isEmpty && left > 0 { Text(tr("{0} not in a room yet", left)) }
                }
                Section(tr("Chaperones")) {
                    ForEach(chaperones.indices, id: \.self) { i in
                        VStack {
                            TextField(tr("Name"), text: $chaperones[i].name)
                            TextField(tr("Phone"), text: Binding(get: { chaperones[i].phone ?? "" }, set: { chaperones[i].phone = $0.isEmpty ? nil : $0 })).keyboardType(.phonePad)
                            TextField(tr("Role, e.g. team parent"), text: Binding(get: { chaperones[i].role ?? "" }, set: { chaperones[i].role = $0.isEmpty ? nil : $0 }))
                        }
                    }
                    .onDelete { chaperones.remove(atOffsets: $0) }
                    Button(tr("Add a chaperone"), systemImage: "person.badge.plus") { chaperones.append(TripChaperone(name: "")) }
                }
                Section(tr("Notes for families")) { TextField(tr("Pack two uniforms. Curfew 10pm."), text: $notes, axis: .vertical) }
                ErrorBanner(message: error)
                if trip != nil {
                    Section { Button(tr("Delete trip"), role: .destructive) { confirmDelete = true } }
                }
            }
            .navigationTitle(trip == nil ? tr("Plan a trip") : tr("Edit trip"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(trip == nil ? tr("Post") : tr("Save")) { Task { await save() } }.disabled(busy || title.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
            .confirmationDialog(tr("Delete this trip? Families won't see the hotel, rooms or flights any more."), isPresented: $confirmDelete, titleVisibility: .visible) {
                Button(tr("Delete trip"), role: .destructive) { Task { await remove() } }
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
        } catch { self.error = error.userMessage }
    }

    private func remove() async {
        guard let t = trip else { return }
        do {
            try await model.api.send("DELETE", "/trips/\(t.id)")
            onSaved(nil)
            dismiss()
        } catch { self.error = error.userMessage }
    }
}

private struct FlightForm: View {
    @Binding var flight: TripFlight
    let roster: [TripPerson]
    var body: some View {
        Form {
            Section {
                TextField(tr("Airline"), text: text(\.airline))
                TextField(tr("Flight number"), text: text(\.number)).textInputAutocapitalization(.characters)
                TextField(tr("From, e.g. SFO"), text: text(\.from)).textInputAutocapitalization(.characters)
                TextField(tr("To, e.g. SAN"), text: text(\.to)).textInputAutocapitalization(.characters)
                DatePicker(tr("Departs"), selection: Binding(get: { flight.departsAt ?? .now }, set: { flight.departsAt = $0 }))
                DatePicker(tr("Arrives"), selection: Binding(get: { flight.arrivesAt ?? flight.departsAt ?? .now }, set: { flight.arrivesAt = $0 }))
                TextField(tr("Notes, e.g. meet at gate B12"), text: text(\.notes))
            }
            Section {
                Toggle(tr("Whole team on this flight"), isOn: $flight.everyone)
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
                TextField(tr("Room"), text: $room.name)
                TextField(tr("Chaperone in the room (optional)"), text: Binding(get: { room.chaperone ?? "" }, set: { room.chaperone = $0.isEmpty ? nil : $0 }))
            }
            Section(tr("Players")) {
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
/// The trip and scouts for an event page.
@Observable final class EventTravelData {
    var trip: Trip?
    var scouts: [Scout] = []
    var canEditScouts = false

    func load(_ api: APIClient, eventId: String) async {
        trip = (try? await api.get("/events/\(eventId)/trip", as: TripEnvelope.self))?.trip
        if let s: ScoutList = try? await api.get("/events/\(eventId)/scouts") {
            scouts = s.scouts
            canEditScouts = s.canEdit
        }
    }
}

struct EventTravelSections: View {
    @Environment(AppModel.self) private var model
    let event: EventDetail
    /// Loaded by the event page (so no invisible row is needed to start it).
    let data: EventTravelData
    private var trip: Trip? { data.trip }
    private var scouts: [Scout] { data.scouts }
    private var canEditScouts: Bool { data.canEditScouts }
    @State private var editing: TripEditTarget?
    @State private var teamEvents: [TeamEvent] = []
    @State private var addingScout = false
    @State private var emailing = false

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
                    Button(tr("Plan a trip"), systemImage: "airplane") { Task { await edit() } }
                } footer: { Text(event.travel == true ? tr("This one's a long way from home. Post the hotel, rooms, flights and chaperones.") : tr("Traveling for this one? Post the hotel, rooms, flights and chaperones.")) }
                .listRowBackground(Theme.card)
            }
            if event.canManage && !event.isCancelled && event.type != .practice {
                Section {
                    Button(tr("Email the roster"), systemImage: "envelope") { emailing = true }
                } footer: { Text(tr("Send the roster PDF to the other team, the scorer or the tournament desk.")) }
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
                            if canEditScouts { Button(tr("Remove"), role: .destructive) { Task { await removeScout(s) } } }
                        }
                    }
                    if scouts.isEmpty { Text(tr("Know which colleges or clubs are sending someone? Add them so players know who's watching.")).font(.barlow(.callout)).foregroundStyle(.secondary) }
                    if canEditScouts { Button(tr("Add a scout"), systemImage: "plus") { addingScout = true } }
                } header: { SectionHeading(tr("Scouts coming") + (scouts.isEmpty ? "" : " · \(scouts.count)")) }
                .listRowBackground(Theme.card)
            }
        }
        .sheet(item: $editing) { target in
            TripEditorView(teamId: event.teamId, trip: target.trip, events: teamEvents, eventId: event.id) { saved in data.trip = saved }
        }
        .sheet(isPresented: $addingScout) { AddScoutView(eventId: event.id) { data.scouts = $0 } }
        .sheet(isPresented: $emailing) { RosterEmailView(eventId: event.id) }
    }


    private func edit() async {
        teamEvents = (try? await model.api.get("/events?scope=team&scopeId=\(event.teamId)")) ?? []
        editing = TripEditTarget(trip: trip)
    }

    private func removeScout(_ s: Scout) async {
        try? await model.api.send("DELETE", "/scouts/\(s.id)")
        data.scouts.removeAll { $0.id == s.id }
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
                TextField(tr("Name"), text: $name)
                TextField(tr("School or club"), text: $organization)
                TextField(tr("Title, e.g. assistant coach"), text: $title)
                TextField(tr("Email"), text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                TextField(tr("Notes, e.g. looking at 2029 grads"), text: $notes, axis: .vertical)
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("Add a scout"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Add")) {
                        Task {
                            do {
                                let body: JSONBody = ["name": .string(name), "organization": .opt(organization), "title": .opt(title), "email": .opt(email), "notes": .opt(notes)]
                                let r: ScoutList = try await model.api.send("POST", "/events/\(eventId)/scouts", body: body)
                                onSaved(r.scouts)
                                dismiss()
                            } catch { self.error = error.userMessage }
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

// MARK: - Recruiting links

/// "Shared with scouts": private links to the player's profile, with open counts. Goes inside a Form.
struct ShareLinksSection: View {
    @Environment(AppModel.self) private var model
    let playerId: String
    let firstName: String
    @State private var links: [ProfileLink] = []
    @State private var creating = false

    var body: some View {
        Section {
            ForEach(links) { l in
                VStack(alignment: .leading, spacing: 2) {
                    Text(l.recipientName).font(.barlow(.body, .semibold)) + Text(l.recipientOrg.map { " · \($0)" } ?? "").font(.barlow(.caption)).foregroundColor(.secondary)
                    Text(!l.active ? tr("Turned off") : l.views > 0 ? trn(l.views, "Opened once · last {0}", "Opened {0} times · last {1}", l.lastViewedAt?.formatted(.relative(presentation: .named).locale(L10n.locale)) ?? "—") : tr("Not opened yet"))
                        .font(.barlow(.caption)).foregroundStyle(l.views > 0 && l.active ? Theme.pitch : .secondary)
                    if l.active, let u = URL(string: l.url) {
                        HStack { ShareLink(tr("Send link"), item: u).font(.barlow(.caption, .bold)); Spacer() }
                    }
                }
                .swipeActions { if l.active { Button(tr("Turn off"), role: .destructive) { Task { await revoke(l) } } } }
            }
            Button(tr("Share {0}'s profile with a scout", firstName), systemImage: "paperplane") { creating = true }
        } header: { Text(tr("Shared with scouts")) } footer: {
            Text(tr("A private link to {0}'s profile, stats and highlights. You'll see when it's opened.", firstName))
        }
        .task { await load() }
        .sheet(isPresented: $creating, onDismiss: { Task { await load() } }) { NewShareLinkView(playerId: playerId, firstName: firstName) }
    }

    private func load() async { links = (try? await model.api.get("/players/\(playerId)/share-links")) ?? [] }
    private func revoke(_ l: ProfileLink) async {
        try? await model.api.send("DELETE", "/share-links/\(l.id)")
        await load()
    }
}

private struct NewShareLinkView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let playerId: String
    let firstName: String
    @State private var scouts: [ScoutOption] = []
    @State private var clips: [ShareableClip] = []
    @State private var scoutId = ""
    @State private var name = ""
    @State private var org = ""
    @State private var email = ""
    @State private var note = ""
    @State private var include: Set<String> = ["photo", "school", "grad", "gpa", "stats", "clips"]
    @State private var clipIds: Set<String> = []
    @State private var sendEmail = true
    @State private var error: String?
    private let fields = [("photo", tr("Photo")), ("school", tr("School")), ("grad", tr("Graduation")), ("gpa", "GPA"), ("stats", tr("Season stats")), ("clips", tr("Highlights")), ("email", tr("Email")), ("phone", tr("Phone")), ("instagram", "Instagram")]

    var body: some View {
        NavigationStack {
            Form {
                if !scouts.isEmpty {
                    Picker(tr("Scout from an event"), selection: $scoutId) {
                        Text(tr("Someone else")).tag("")
                        ForEach(scouts) { s in Text("\(s.name)\(s.organization.map { ", \($0)" } ?? "")").tag(s.id) }
                    }
                    .onChange(of: scoutId) { _, id in
                        if let s = scouts.first(where: { $0.id == id }) { name = s.name; org = s.organization ?? ""; email = s.email ?? "" }
                    }
                }
                Section(tr("For")) {
                    TextField(tr("Name"), text: $name)
                    TextField(tr("School or club"), text: $org)
                    TextField(tr("Email"), text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                    if !email.isEmpty { Toggle(tr("Email them the link"), isOn: $sendEmail) }
                }
                Section(tr("Include")) {
                    ForEach(fields, id: \.0) { k, label in
                        Toggle(label, isOn: Binding(get: { include.contains(k) }, set: { on in if on { include.insert(k) } else { include.remove(k) } }))
                    }
                }
                if include.contains("clips") {
                    Section(tr("Highlights")) {
                        ForEach(clips) { c in
                            Toggle(isOn: Binding(get: { clipIds.contains(c.id) }, set: { on in if on { clipIds.insert(c.id) } else { clipIds.remove(c.id) } })) {
                                VStack(alignment: .leading) {
                                    Text(c.title).font(.barlow(.subheadline))
                                    Text("\(c.eventLabel) · \(c.seconds)s\(c.tagged ? " · " + tr("{0} tagged", firstName) : "")").font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                        }
                        if clips.isEmpty { Text(tr("No clips from {0}'s games yet.", firstName)).foregroundStyle(.secondary) }
                    }
                }
                Section(tr("Note")) { TextField(tr("Thanks for coming to the showcase…"), text: $note, axis: .vertical) }
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("Share with a scout"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(tr("Create")) { Task { await create() } }.disabled(name.isEmpty) }
            }
            .task {
                scouts = (try? await model.api.get("/players/\(playerId)/scouts")) ?? []
                clips = (try? await model.api.get("/players/\(playerId)/shareable-clips")) ?? []
            }
        }
    }

    private func create() async {
        let body: JSONBody = [
            "scoutId": scoutId.isEmpty ? .null : .string(scoutId), "recipientName": .string(name), "recipientOrg": .opt(org), "recipientEmail": .opt(email),
            "note": .opt(note), "include": .array(include.map { .string($0) }), "clipIds": .array(clipIds.map { .string($0) }), "sendEmail": .bool(sendEmail)
        ]
        do {
            let _: ProfileLink = try await model.api.send("POST", "/players/\(playerId)/share-links", body: body)
            dismiss()
        } catch { self.error = error.userMessage }
    }
}

// MARK: - Roster sheet by email

struct RosterEmailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let eventId: String
    @State private var to = ""
    @State private var note = ""
    @State private var fields: Set<String> = ["position"]
    @State private var error: String?
    @State private var sent: Int?
    private let all = [("position", tr("Position")), ("photo", tr("Photo")), ("birthdate", tr("Birthday")), ("school", tr("School")), ("grad", tr("Graduation"))]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(tr("scorer@tournament.org, coach@eagles.org"), text: $to, axis: .vertical).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                } header: { Text(tr("To")) } footer: { Text(tr("The PDF has jersey numbers and names, plus what you pick. Replies come to you.")) }
                Section(tr("Include")) {
                    ForEach(all, id: \.0) { k, label in
                        Toggle(label, isOn: Binding(get: { fields.contains(k) }, set: { on in if on { fields.insert(k) } else { fields.remove(k) } }))
                    }
                }
                Section(tr("Note")) { TextField(tr("See you at field 4"), text: $note) }
                ErrorBanner(message: error)
                if let sent { Label(trn(sent, "Sent to 1 address", "Sent to {0} addresses"), systemImage: "checkmark.circle.fill").foregroundStyle(Theme.pitch) }
            }
            .navigationTitle(tr("Email the roster"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(sent == nil ? tr("Cancel") : tr("Done")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Send")) {
                        Task {
                            do {
                                let r: SentCount = try await model.api.send("POST", "/events/\(eventId)/roster-email", body: ["to": JSONValue.string(to), "note": .opt(note), "fields": .array(fields.map { .string($0) })])
                                sent = r.sent; error = nil
                            } catch { self.error = error.userMessage }
                        }
                    }
                    .disabled(to.isEmpty || sent != nil)
                }
            }
        }
    }
}
