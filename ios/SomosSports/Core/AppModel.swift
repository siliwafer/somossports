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
    private(set) var user: User? {
        // The icon follows the account: picked here, on the web or on another phone.
        didSet { if let icon = user?.appIcon, icon != oldValue?.appIcon { AppIcons.apply(icon) } }
    }
    private(set) var clubs: [ClubRef] = []
    var household: Household?
    var teams: [TeamSummary] = []
    var unreadNotifications = 0
    var unreadChat = 0
    /// RSVPs, payments, forms and requests waiting on you (from Today).
    var needs: [NeedsAnswer] = []
    var pushToken: String?
    /// The selected tab, and a screen to open there (from a tapped notification).
    var selectedTab: AppTab = .today
    var pendingEventId: String?
    var pendingChannelId: String?
    /// A page opened from a link or notification, shown over the tabs.
    var presentedLink: AppLink?
    /// An invite code from a tapped https://somossports.com/join/CODE link, shown as Join.
    var pendingJoinCode: String?
    /// Parent, player, coach, ref, organizer; the setup checklist; organizations for organizer mode.
    var roles: MyRoles?
    /// Organizer mode: Today and Schedule show this organization instead of your own day. Empty for your own view.
    var orgMode: String = UserDefaults.standard.string(forKey: "orgMode") ?? "" {
        didSet { UserDefaults.standard.set(orgMode, forKey: "orgMode") }
    }
    var orgModeName: String? { roles?.orgs.first { $0.id == orgMode }?.name }

    var api: APIClient { APIClient(baseURL: serverURL, token: token) }
    var isSignedIn: Bool { token != nil && user != nil }

    init() {
        let saved = UserDefaults.standard.string(forKey: "serverURL")
        // The simulator talks to the Mac's dev server; a real iPhone uses the hosted development server.
        #if targetEnvironment(simulator)
        let key = "TLDefaultServerURL"
        #else
        let key = "TLDeviceServerURL"
        #endif
        let fallback = Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "http://localhost:5173"
        serverURL = URL(string: saved ?? fallback) ?? URL(string: fallback)!
        token = Keychain.read("session")
        // Open signed in from the last saved snapshot, so the app works without a connection.
        if token != nil, let snap: AccountSnapshot = LocalCache.read("account", "me") {
            user = snap.user
            clubs = snap.clubs
            household = snap.household
            teams = snap.teams
            roles = snap.roles
        }
    }

    private func saveSnapshot() {
        guard let user else { return }
        LocalCache.write("account", "me", AccountSnapshot(user: user, clubs: clubs, household: household, teams: teams, roles: roles))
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
        // A team's family code: carry on to picking which kids join (once they're added).
        let code = inviteCode.trimmingCharacters(in: .whitespaces).uppercased()
        if !code.isEmpty, let preview: InvitePreviewKind = try? await api.get("/invites/\(code)"), preview.kind == "team_family" { pendingJoinCode = code }
    }

    private func finishAuth(_ res: AuthResponse) async throws {
        token = res.token
        Keychain.write("session", res.token)
        user = res.user
        try await refreshMe()
        await registerPushIfNeeded()
    }

    /// Bumped when the language changes, so every screen redraws in it.
    var languageVersion = 0

    /// Pick the app's language (nil follows the device). Saved to the account too, so
    /// notifications and emails come in it.
    func setLanguage(_ code: String?) {
        L10n.chosen = code
        languageVersion += 1
        Task { try? await api.send("PUT", "/me/locale", body: ["locale": code.map { JSONValue.string($0) } ?? .null]) }
    }

    func refreshMe() async throws {
        let me: MeResponse = try await api.get("/me")
        if LocalCache.userId != me.user.id { LocalCache.setUser(me.user.id) }
        user = me.user
        // A language chosen on the web (or another device) applies here too.
        if let l = me.user.locale, L10n.chosen != l, ["en", "es", "zh"].contains(l) {
            L10n.chosen = l
            languageVersion += 1
        }
        clubs = me.clubs
        async let teamsTask: [TeamSummary] = api.get("/teams")
        if me.user.householdId != nil {
            household = try? await api.get("/household")
        }
        teams = (try? await teamsTask) ?? []
        await refreshRoles()
        saveSnapshot()
        await refreshBadges()
    }

    func refreshRoles() async {
        if let r: MyRoles = try? await api.get("/me/roles") {
            roles = r
            if !orgMode.isEmpty && !r.orgs.contains(where: { $0.id == orgMode }) { orgMode = "" }
        }
    }

    func refreshNeeds() async {
        let start = Calendar.current.startOfDay(for: .now)
        let end = Calendar.current.date(byAdding: .day, value: 1, to: start)!
        let f = ISO8601.withFraction
        if let t: TodayResponse = try? await api.get("/today?from=\(f.string(from: start))&to=\(f.string(from: end))") { needs = t.needs }
    }

    func refreshBadges() async {
        if let n: NotificationsResponse = try? await api.get("/notifications") { unreadNotifications = n.unread }
        if user?.canMessage == true, let ch: [Channel] = try? await api.get("/channels") {
            unreadChat = ch.reduce(0) { $0 + $1.unread }
            LocalCache.saveChannels(ch)
        }
    }

    func updatePreferences(_ body: JSONBody) async throws {
        let me: MeResponse = try await api.send("PATCH", "/me", body: body)
        user = me.user
    }

    /// A media or API path from the server ("/media/…", "/api/v1/…") as a full URL.
    func absolute(_ path: String) -> URL? {
        if path.hasPrefix("http") { return URL(string: path) }
        let base = serverURL.absoluteString.hasSuffix("/") ? String(serverURL.absoluteString.dropLast()) : serverURL.absoluteString
        return URL(string: base + path)
    }

    /// Download a clip to a temporary file so it can be saved or shared.
    func downloadClip(_ clip: Clip) async throws -> URL {
        guard let path = clip.downloadUrl, let url = absolute(path) else { throw APIError(status: 0, code: "not_ready", message: tr("This clip isn't ready yet")) }
        var req = URLRequest(url: url)
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "authorization") }
        let (file, response) = try await URLSession.shared.download(for: req)
        guard ((response as? HTTPURLResponse)?.statusCode ?? 0) < 300 else { throw APIError(status: 0, code: "download", message: tr("Couldn't download the clip")) }
        let name = (clip.title ?? "clip").replacingOccurrences(of: "/", with: "-")
        let dest = FileManager.default.temporaryDirectory.appending(path: "\(name)-\(clip.id).mp4")
        try? FileManager.default.removeItem(at: dest)
        try FileManager.default.moveItem(at: file, to: dest)
        return dest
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
        Task { await LeaveAlerts.cancelAll() }
        token = nil
        user = nil
        household = nil
        teams = []
        clubs = []
        roles = nil
        orgMode = ""
        Keychain.delete("session")
        InstantSync.shared.disable()
        LocalCache.clear()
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
        if let path = info["path"] as? String, let link = AppLink(path: path) {
            open(link)
        } else if let channelId = info["channelId"] as? String, !channelId.isEmpty, user?.canMessage == true {
            selectedTab = .chat
            pendingChannelId = channelId
        } else if let eventId = info["eventId"] as? String, !eventId.isEmpty {
            selectedTab = .schedule
            pendingEventId = eventId
        }
    }
}

enum AppTab: Hashable {
    case today, schedule, chat, me
}

/// Minimal Keychain wrapper for the session token.
nonisolated enum Keychain {
    private static let service = "com.siliwafer.somossports"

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

nonisolated struct InvitePreviewKind: Decodable, Sendable { let kind: String }
