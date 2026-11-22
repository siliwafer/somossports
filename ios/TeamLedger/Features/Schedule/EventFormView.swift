import SwiftUI

/// Create or edit an event (coaches, managers, club schedulers).
struct EventFormView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let teams: [TeamSummary]
    let existing: EventDetail?

    @State private var teamId = ""
    @State private var type: EventType = .practice
    @State private var title = ""
    @State private var opponent = ""
    @State private var homeAway = "home"
    @State private var start = Calendar.current.date(bySettingHour: 17, minute: 0, second: 0, of: .now.addingTimeInterval(86400)) ?? .now
    @State private var duration = 90
    @State private var arriveEarly = 15
    @State private var locationName = ""
    @State private var address = ""
    @State private var notes = ""
    @State private var error: String?
    @State private var busy = false

    /// The chosen team's sport, so a swim team schedules a "Meet" rather than a "Game".
    private var sport: String { existing?.sport ?? teams.first { $0.id == teamId }?.sport ?? "" }

    var body: some View {
        NavigationStack {
            Form {
                if existing == nil {
                    Picker(tr("Team"), selection: $teamId) {
                        ForEach(teams) { Text($0.name).tag($0.id) }
                    }
                }
                Picker(tr("Type"), selection: $type) {
                    ForEach(EventType.allCases, id: \.self) { Text($0.label(for: sport)).tag($0) }
                }
                if type == .game {
                    TextField(Sport.of(sport).solo ? tr("Opponent or meet name (optional)") : tr("Opponent"), text: $opponent)
                    Picker(tr("Home or away"), selection: $homeAway) {
                        Text(tr("Home")).tag("home"); Text(tr("Away")).tag("away"); Text(tr("Neutral")).tag("neutral")
                    }
                } else {
                    TextField(type == .practice ? tr("Title (optional)") : type == .expo ? tr("Title, e.g. College ID Showcase") : tr("Title"), text: $title)
                    if type == .tournament {
                        Picker(tr("Home or away"), selection: $homeAway) {
                            Text(tr("Home")).tag("home"); Text(tr("Away")).tag("away"); Text(tr("Neutral")).tag("neutral")
                        }
                    }
                    if type == .expo || type == .practice {
                        Text(tr("On the schedule only: never in standings or brackets. Add the scouts coming once it's saved."))
                            .font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                }
                Section(tr("Time")) {
                    DatePicker(tr("Starts"), selection: $start)
                    Stepper(tr("Length: {0} min", duration), value: $duration, in: 15...600, step: 15)
                    Stepper(tr("Arrive {0} min early", arriveEarly), value: $arriveEarly, in: 0...120, step: 5)
                }
                Section(tr("Location")) {
                    TextField(tr("Field or venue"), text: $locationName)
                    TextField(tr("Address"), text: $address).textContentType(.fullStreetAddress)
                }
                Section(footer: Text(existing == nil ? tr("Families get a notification.") : tr("Families are told what changed."))) {
                    TextField(tr("Notes for families, e.g. white jersey"), text: $notes, axis: .vertical)
                }
                ErrorBanner(message: error)
            }
            .navigationTitle(existing == nil ? tr("New event") : tr("Edit event"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(existing == nil ? tr("Add") : tr("Save")) { Task { await save() } }.disabled(busy || teamId.isEmpty)
                }
            }
            .onAppear(perform: prefill)
        }
    }

    private func prefill() {
        guard let e = existing else {
            if teamId.isEmpty { teamId = teams.first?.id ?? "" }
            return
        }
        teamId = e.teamId
        type = e.type
        title = e.title ?? ""
        opponent = e.opponent ?? ""
        homeAway = e.homeAway ?? "home"
        start = e.startsAt
        duration = Int(e.endsAt.timeIntervalSince(e.startsAt) / 60)
        arriveEarly = e.arriveAt.map { Int(e.startsAt.timeIntervalSince($0) / 60) } ?? 0
        locationName = e.locationName ?? ""
        address = e.address ?? ""
        notes = e.notes ?? ""
    }

    private func save() async {
        busy = true
        defer { busy = false }
        let body: JSONBody = [
            "type": .string(type.rawValue),
            "title": type == .game ? .null : .opt(title),
            "opponent": type == .game ? .opt(opponent) : .null,
            "homeAway": type == .game || type == .tournament ? .string(homeAway) : .null,
            "startsAt": .date(start),
            "endsAt": .date(start.addingTimeInterval(Double(duration) * 60)),
            "arriveAt": arriveEarly > 0 ? .date(start.addingTimeInterval(Double(-arriveEarly) * 60)) : .null,
            "locationName": .opt(locationName),
            "address": .opt(address),
            "notes": .opt(notes)
        ]
        do {
            if let e = existing {
                try await model.api.send("PATCH", "/events/\(e.id)", body: body)
            } else {
                try await model.api.send("POST", "/teams/\(teamId)/events", body: body)
            }
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
