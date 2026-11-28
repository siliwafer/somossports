import EventKit
import Foundation
import Observation

/// "Instant sync": writes events straight into a Somos Sports calendar on the
/// iPhone with EventKit, instead of waiting for a subscribed feed to refresh.
/// Runs when the app opens, on pull-to-refresh, and when a push arrives.
@Observable
final class InstantSync {
    static let shared = InstantSync()

    private let store = EKEventStore()
    private let defaults = UserDefaults.standard

    private(set) var isEnabled: Bool
    private(set) var lastSync: Date?
    private(set) var lastError: String?
    private(set) var isSyncing = false
    /// Which events to mirror: household (default), a kid, a team, or "my days".
    var scope: FeedScope {
        didSet { defaults.set(scope.rawValue, forKey: Keys.scope) }
    }
    var scopeId: String? {
        didSet { defaults.set(scopeId, forKey: Keys.scopeId) }
    }

    private enum Keys {
        static let enabled = "instantSync.enabled"
        static let calendarId = "instantSync.calendarId"
        static let map = "instantSync.map" // server event id → EKEvent identifier
        static let scope = "instantSync.scope"
        static let scopeId = "instantSync.scopeId"
        static let lastSync = "instantSync.lastSync"
    }

    private init() {
        isEnabled = defaults.bool(forKey: Keys.enabled)
        scope = FeedScope(rawValue: defaults.string(forKey: Keys.scope) ?? "") ?? .household
        scopeId = defaults.string(forKey: Keys.scopeId)
        lastSync = defaults.object(forKey: Keys.lastSync) as? Date
    }

    var authorized: Bool { EKEventStore.authorizationStatus(for: .event) == .fullAccess }

    func enable(using api: APIClient) async {
        lastError = nil
        do {
            let granted = try await store.requestFullAccessToEvents()
            guard granted else {
                lastError = tr("Calendar access was not allowed. Turn it on in Settings › Privacy › Calendars.")
                return
            }
            isEnabled = true
            defaults.set(true, forKey: Keys.enabled)
            await sync(using: api)
        } catch {
            lastError = error.localizedDescription
        }
    }

    /// Turns sync off and removes the Somos Sports calendar from the phone.
    func disable() {
        isEnabled = false
        defaults.set(false, forKey: Keys.enabled)
        if authorized, let id = defaults.string(forKey: Keys.calendarId), let cal = store.calendar(withIdentifier: id) {
            try? store.removeCalendar(cal, commit: true)
        }
        defaults.removeObject(forKey: Keys.calendarId)
        defaults.removeObject(forKey: Keys.map)
    }

    private func somosSportsCalendar() throws -> EKCalendar {
        if let id = defaults.string(forKey: Keys.calendarId), let cal = store.calendar(withIdentifier: id) { return cal }
        let cal = EKCalendar(for: .event, eventStore: store)
        cal.title = "Somos Sports"
        cal.cgColor = CGColor(red: 0.06, green: 0.46, blue: 0.43, alpha: 1)
        // Prefer iCloud so the calendar shows on the user's other Apple devices; fall back to local.
        cal.source = store.sources.first { $0.sourceType == .calDAV && $0.title.lowercased().contains("icloud") }
            ?? store.defaultCalendarForNewEvents?.source
            ?? store.sources.first { $0.sourceType == .local }
        try store.saveCalendar(cal, commit: true)
        defaults.set(cal.calendarIdentifier, forKey: Keys.calendarId)
        return cal
    }

    func sync(using api: APIClient) async {
        guard isEnabled, authorized, !isSyncing else { return }
        isSyncing = true
        defer { isSyncing = false }
        do {
            var path = "/calendar/events?scope=\(scope.rawValue)"
            if let scopeId, scope == .player || scope == .team { path += "&scopeId=\(scopeId)" }
            let events: [TeamEvent] = try await api.get(path)
            let calendar = try somosSportsCalendar()
            var map = defaults.dictionary(forKey: Keys.map) as? [String: String] ?? [:]
            let seen = Set(events.map(\.id))

            for e in events {
                let ek = map[e.id].flatMap { store.calendarItem(withIdentifier: $0) as? EKEvent } ?? EKEvent(eventStore: store)
                ek.calendar = calendar
                ek.title = e.displayTitle
                ek.startDate = e.startsAt
                ek.endDate = e.endsAt
                ek.location = [e.locationName, e.address].compactMap { $0 }.joined(separator: ", ")
                ek.url = e.mapsUrl.flatMap(URL.init(string:))
                var notes: [String] = []
                if e.isCancelled { notes.append(e.cancelReason.map { tr("Cancelled: {0}", $0) } ?? tr("CANCELLED")) }
                if let arrive = e.arriveAt { notes.append(tr("Arrive {0} · Starts {1}", arrive.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)), e.startsAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))) }
                if let n = e.notes { notes.append(n) }
                if !e.drivers.isEmpty { notes.append(tr("Driving: {0}", e.drivers.joined(separator: ", "))) }
                notes.append(tr("Team: {0}", e.teamName))
                ek.notes = notes.joined(separator: "\n")
                ek.alarms = e.isCancelled ? nil : [EKAlarm(absoluteDate: (e.arriveAt ?? e.startsAt).addingTimeInterval(-3600))]
                try store.save(ek, span: .thisEvent, commit: false)
                map[e.id] = ek.calendarItemIdentifier
            }
            // Events that disappeared from the schedule (deleted, or the kid left the team).
            for (serverId, ekId) in map where !seen.contains(serverId) {
                // The server only returns the last 60 days; keep older history on the phone.
                if let ek = store.calendarItem(withIdentifier: ekId) as? EKEvent,
                   ek.startDate > Date.now.addingTimeInterval(-59 * 86400) {
                    try store.remove(ek, span: .thisEvent, commit: false)
                }
                map.removeValue(forKey: serverId)
            }
            try store.commit()
            defaults.set(map, forKey: Keys.map)
            lastSync = .now
            defaults.set(lastSync, forKey: Keys.lastSync)
            lastError = nil
        } catch {
            store.reset()
            lastError = error.localizedDescription
        }
    }
}
