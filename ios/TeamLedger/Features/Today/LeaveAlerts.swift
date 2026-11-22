import CoreLocation
import UserNotifications

/// "When to leave": the phone's location (asked for only when you tap), the
/// drive time from the server, and a local notification at the time to leave.
@MainActor
final class OneShotLocation: NSObject, @preconcurrency CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var waiting: CheckedContinuation<CLLocation?, Never>?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    func current() async -> CLLocation? {
        if let recent = manager.location, recent.timestamp.timeIntervalSinceNow > -300 { return recent }
        return await withCheckedContinuation { c in
            waiting = c
            switch manager.authorizationStatus {
            case .notDetermined: manager.requestWhenInUseAuthorization()
            case .authorizedWhenInUse, .authorizedAlways: manager.requestLocation()
            default: finish(nil)
            }
        }
    }

    private func finish(_ l: CLLocation?) {
        waiting?.resume(returning: l)
        waiting = nil
    }

    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        guard waiting != nil else { return }
        switch m.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: m.requestLocation()
        case .notDetermined: break
        default: finish(nil)
        }
    }
    func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) { finish(locations.last) }
    func locationManager(_ m: CLLocationManager, didFailWithError error: Error) { finish(nil) }
}

enum LeaveAlerts {
    /// A notification when it's time to leave (replacing any earlier one for this event).
    static func schedule(_ d: DriveTime, title: String) async {
        let center = UNUserNotificationCenter.current()
        guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return }
        let id = "leave-\(d.eventId)"
        center.removePendingNotificationRequests(withIdentifiers: [id])
        let fireAt = d.leaveAt.addingTimeInterval(-5 * 60)
        guard fireAt > .now, d.minutes <= longDriveMinutes else { return }
        let content = UNMutableNotificationContent()
        content.title = tr("Leave in 5 minutes")
        content.body = tr(d.source == "traffic" ? "{0}: {1} min drive with traffic." : "{0}: {1} min drive.", title, d.minutes)
        content.sound = .default
        content.userInfo = ["eventId": d.eventId]
        let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: fireAt)
        try? await center.add(UNNotificationRequest(identifier: id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
    }
}
