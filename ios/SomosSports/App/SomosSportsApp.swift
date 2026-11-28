import SwiftUI
import UserNotifications

@main
struct SomosSportsApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    init() { Theme.applyNavigationBarFonts() }

    var body: some Scene {
        WindowGroup {
            RootView()
                .tint(Theme.pitch)
                .font(.barlow(.body))
                .environment(model)
                .task {
                    delegate.model = model
                    await model.restore()
                    #if DEBUG
                    // Dev convenience: `-demoLogin ana` signs in as a seeded demo account.
                    if !model.isSignedIn, let i = CommandLine.arguments.firstIndex(of: "-demoLogin"), i + 1 < CommandLine.arguments.count {
                        try? await model.login(email: "\(CommandLine.arguments[i + 1])@demo.somossports.com", password: "somossports-demo")
                    }
                    #endif
                    await InstantSync.shared.sync(using: model.api)
                }
                // Universal links to somossports.com open the matching screen. The site's
                // apple-app-site-association lists only paths the app handles, so others stay in Safari.
                .onOpenURL { url in _ = model.open(universalLink: url) }
                .onChange(of: scenePhase) { _, phase in
                    guard phase == .active, model.isSignedIn else { return }
                    Task {
                        // Also notices a session that ended elsewhere (password reset, sign-out) and shows sign-in.
                        await model.restore()
                        await InstantSync.shared.sync(using: model.api)
                    }
                }
        }
    }
}

/// Push notifications: registers the APNs token with the server and re-syncs
/// the phone calendar when a schedule change arrives.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var model: AppModel?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        Task {
            let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])) ?? false
            if granted { application.registerForRemoteNotifications() }
        }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        model?.pushToken = token
        Task { await model?.registerPushIfNeeded() }
    }

    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any]) async -> UIBackgroundFetchResult {
        // A cancelled or moved game: its "time to leave" alert must not fire.
        if let kind = userInfo["kind"] as? String, kind == "event_cancelled" || kind == "event_changed" || kind == "weather", let id = userInfo["eventId"] as? String { LeaveAlerts.cancel(eventId: id) }
        guard let model else { return .noData }
        await InstantSync.shared.sync(using: model.api)
        await model.refreshBadges()
        return .newData
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        let info = notification.request.content.userInfo
        if let kind = info["kind"] as? String, kind == "event_cancelled" || kind == "event_changed" || kind == "weather", let id = info["eventId"] as? String { LeaveAlerts.cancel(eventId: id) }
        return [.banner, .sound, .list]
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        model?.open(pushUserInfo: response.notification.request.content.userInfo)
    }
}
