import Foundation

/// Translations shared with the web and Android apps (web/src/lib/i18n/*.json, copied
/// here by `npm run i18n`). Keys are the English text; `{0}` marks a value.
/// The language follows the device (or the per-app language in iOS Settings).
nonisolated enum L10n {
    /// en, es or zh.
    static let language: String = {
        let pref = Bundle.preferredLocalizations(from: ["en", "es", "zh-Hans"], forPreferences: Locale.preferredLanguages).first ?? "en"
        if pref.hasPrefix("es") { return "es" }
        if pref.hasPrefix("zh") { return "zh" }
        return "en"
    }()

    /// For the API's Accept-Language, so the server writes errors and titles in it too.
    static var acceptLanguage: String { language == "zh" ? "zh-Hans" : language }

    private static let table: [String: String] = {
        guard language != "en",
              let url = Bundle.main.url(forResource: language, withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: String] else { return [:] }
        return dict
    }()

    static func lookup(_ key: String) -> String { table[key] ?? key }
}

/// Translate a UI string. tr("Opened {0} times", n)
nonisolated func tr(_ key: String, _ args: Any?...) -> String {
    var s = L10n.lookup(key)
    for (i, a) in args.enumerated() {
        s = s.replacingOccurrences(of: "{\(i)}", with: a.map { "\($0)" } ?? "")
    }
    return s
}
