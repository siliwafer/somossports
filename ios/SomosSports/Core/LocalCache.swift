import Foundation

/// What the app keeps on the phone so it opens instantly and works offline: who you are,
/// your teams, the chat list and the latest messages in each conversation, and chat photos.
/// Kept per account in Caches, and wiped on sign-out.
nonisolated enum LocalCache {
    private static var root: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appending(path: "somossports", directoryHint: .isDirectory)
    }

    /// The signed-in account's folder. Set from the saved snapshot, then from /me.
    nonisolated(unsafe) static var userId: String? = UserDefaults.standard.string(forKey: "cacheUser")

    private static func dir(_ sub: String) -> URL? {
        guard let userId else { return nil }
        let d = root.appending(path: userId, directoryHint: .isDirectory).appending(path: sub, directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    private static func safe(_ name: String) -> String { name.replacingOccurrences(of: "/", with: "_") }

    static func read<T: Decodable>(_ sub: String, _ name: String, as: T.Type = T.self) -> T? {
        guard let d = dir(sub), let data = try? Data(contentsOf: d.appending(path: safe(name) + ".json")) else { return nil }
        return try? APIClient.decoder.decode(T.self, from: data)
    }

    static func write<T: Encodable>(_ sub: String, _ name: String, _ value: T) {
        guard let d = dir(sub), let data = try? APIClient.encoder.encode(value) else { return }
        try? data.write(to: d.appending(path: safe(name) + ".json"), options: .atomic)
    }

    // MARK: Chat

    static func messages(_ channelId: String) -> [Message] { read("chat", channelId) ?? [] }
    /// Keeps the latest 150 messages of a conversation.
    static func saveMessages(_ channelId: String, _ list: [Message]) { write("chat", channelId, Array(list.suffix(150))) }
    static func channels() -> [Channel]? { read("chat", "channels") }
    static func saveChannels(_ list: [Channel]) { write("chat", "channels", list) }

    /// A chat photo or document, by attachment id (the URL's signature changes; the file doesn't).
    static func file(_ attachmentId: String) -> Data? {
        guard let d = dir("files") else { return nil }
        return try? Data(contentsOf: d.appending(path: safe(attachmentId)))
    }
    static func saveFile(_ attachmentId: String, _ data: Data) {
        guard let d = dir("files") else { return }
        try? data.write(to: d.appending(path: safe(attachmentId)), options: .atomic)
    }

    // MARK: Account

    static func setUser(_ id: String?) {
        userId = id
        UserDefaults.standard.set(id, forKey: "cacheUser")
    }

    /// Everything for this account, on sign-out.
    static func clear() {
        if let userId { try? FileManager.default.removeItem(at: root.appending(path: userId)) }
        setUser(nil)
    }
}

/// Who you are and your teams, saved after each refresh so the app opens signed in without a connection.
nonisolated struct AccountSnapshot: Codable, Sendable {
    var user: User
    var clubs: [ClubRef]
    var household: Household?
    var teams: [TeamSummary]
    var roles: MyRoles?
}
