import Foundation
import Observation
import Security

/// Signed-in state shared across the app.
@Observable
final class AppModel {
    var serverURL: URL {
        didSet { UserDefaults.standard.set(serverURL.absoluteString, forKey: "serverURL") }
    }
    private(set) var token: String?
    private(set) var user: User?
    private(set) var clubs: [ClubRef] = []
    var household: Household?
    var teams: [TeamSummary] = []
    var unreadNotifications = 0
    var unreadChat = 0
    var pushToken: String?
    /// The selected tab, and a screen to open there (from a tapped notification).
    var selectedTab: AppTab = .schedule
    var pendingEventId: String?
    var pendingChannelId: String?

    var api: APIClient { APIClient(baseURL: serverURL, token: token) }
    var isSignedIn: Bool { token != nil && user != nil }

    init() {
        let saved = UserDefaults.standard.string(forKey: "serverURL")
        let fallback = Bundle.main.object(forInfoDictionaryKey: "TLDefaultServerURL") as? String ?? "http://localhost:5173"
        serverURL = URL(string: saved ?? fallback) ?? URL(string: fallback)!
        token = Keychain.read("session")
    }

    // MARK: Auth

    func restore() async {
        guard token != nil else { return }
        do {
            try await refreshMe()
            await registerPushIfNeeded()
        } catch let e as APIError where e.status == 401 {
            signOutLocally()
        } catch {
            // Offline: keep the token and try again later.
        }
    }

    func login(email: String, password: String) async throws {
        let res: AuthResponse = try await APIClient(baseURL: serverURL, token: nil)
            .send("POST", "/auth/login", body: ["email": email, "password": password])
        try await finishAuth(res)
    }

    func signup(name: String, email: String, password: String, householdName: String, inviteCode: String) async throws {
        let body: JSONBody = [
            "name": .string(name), "email": .string(email), "password": .string(password),
            "householdName": .opt(householdName), "inviteCode": .opt(inviteCode)
        ]
        let res: AuthResponse = try await APIClient(baseURL: serverURL, token: nil).send("POST", "/auth/signup", body: body)
        try await finishAuth(res)
    }

    private func finishAuth(_ res: AuthResponse) async throws {
        token = res.token
        Keychain.write("session", res.token)
        user = res.user
        try await refreshMe()
        await registerPushIfNeeded()
    }

    func refreshMe() async throws {
        let me: MeResponse = try await api.get("/me")
        user = me.user
        clubs = me.clubs
        async let teamsTask: [TeamSummary] = api.get("/teams")
        if me.user.householdId != nil {
            household = try? await api.get("/household")
        }
        teams = (try? await teamsTask) ?? []
        await refreshBadges()
    }

    func refreshBadges() async {
        if let n: NotificationsResponse = try? await api.get("/notifications") { unreadNotifications = n.unread }
        if user?.canMessage == true, let ch: [Channel] = try? await api.get("/channels") {
            unreadChat = ch.reduce(0) { $0 + $1.unread }
        }
    }

    func updatePreferences(_ body: JSONBody) async throws {
        let me: MeResponse = try await api.send("PATCH", "/me", body: body)
        user = me.user
    }

    /// A page on the web app, e.g. the password reset or privacy policy.
    func webURL(_ path: String) -> URL {
        serverURL.appending(path: path)
    }

    func resendVerification() async throws {
        try await api.send("POST", "/auth/verification")
    }

    /// Signs out every other device; this one stays signed in.
    func changePassword(current: String, new: String) async throws {
        try await api.send("POST", "/me/password", body: ["current": current, "password": new])
    }

    /// Permanently deletes the account (App Store guideline 5.1.1(v)).
    func deleteAccount(password: String) async throws {
        try await api.send("POST", "/me/delete", body: ["password": password])
        signOutLocally()
    }

    func signOut() async {
        if let pushToken { try? await api.send("DELETE", "/devices?token=\(pushToken)") }
        try? await api.send("POST", "/auth/logout")
        signOutLocally()
    }

    private func signOutLocally() {
        token = nil
        user = nil
        household = nil
        teams = []
        clubs = []
        Keychain.delete("session")
        InstantSync.shared.disable()
    }

    // MARK: Push

    /// Tells the server where to push. Called on every launch: the server ties the
    /// registration to this session, so it ends when the session does.
    func registerPushIfNeeded() async {
        guard token != nil, let pushToken else { return }
        #if DEBUG
        let environment = "sandbox" // Builds run from Xcode get development APNs tokens.
        #else
        let environment = "production"
        #endif
        try? await api.send("POST", "/devices", body: ["token": pushToken, "platform": "ios", "environment": environment])
    }

    /// A tapped notification: open the event or conversation it is about.
    func open(pushUserInfo info: [AnyHashable: Any]) {
        if let channelId = info["channelId"] as? String, !channelId.isEmpty, user?.canMessage == true {
            selectedTab = .chat
            pendingChannelId = channelId
        } else if let eventId = info["eventId"] as? String, !eventId.isEmpty {
            selectedTab = .schedule
            pendingEventId = eventId
        }
    }
}

enum AppTab: Hashable {
    case schedule, chat, teams, family, settings
}

/// Minimal Keychain wrapper for the session token.
nonisolated enum Keychain {
    private static let service = "app.teamledger.ios"

    static func read(_ key: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ key: String, _ value: String) {
        delete(key)
        let attrs: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
            kSecValueData as String: Data(value.utf8)
        ]
        SecItemAdd(attrs as CFDictionary, nil)
    }

    static func delete(_ key: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key
        ]
        SecItemDelete(query as CFDictionary)
    }
}
