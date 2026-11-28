import Foundation

/// Translations shared with the web and Android apps (web/src/lib/i18n/*.json, copied
/// here by `npm run i18n`). Keys are the English text; `{0}` marks a value.
/// The language is the one picked in Settings, else the device's.
nonisolated enum L10n {
    static let choices: [(id: String, label: String)] = [("en", "English"), ("es", "Español"), ("zh", "中文")]
    private static let key = "appLanguage"
    private static let lock = NSLock()
    nonisolated(unsafe) private static var cache: (language: String, table: [String: String])?

    /// What the device prefers, among the languages we have.
    static var deviceLanguage: String {
        let pref = Bundle.preferredLocalizations(from: ["en", "es", "zh-Hans"], forPreferences: Locale.preferredLanguages).first ?? "en"
        return pref.hasPrefix("es") ? "es" : pref.hasPrefix("zh") ? "zh" : "en"
    }

    /// The language picked in Settings, or nil to follow the device.
    static var chosen: String? {
        get { UserDefaults.standard.string(forKey: key) }
        set {
            UserDefaults.standard.set(newValue, forKey: key)
            lock.lock(); cache = nil; lock.unlock()
        }
    }

    /// en, es or zh.
    static var language: String { chosen ?? deviceLanguage }

    /// For the API's Accept-Language, so the server writes errors and titles in it too.
    static var acceptLanguage: String { language == "zh" ? "zh-Hans" : language }

    /// Dates and numbers in the app's language.
    static var locale: Locale { Locale(identifier: language == "zh" ? "zh-Hans" : language == "es" ? "es-MX" : language) }

    static func lookup(_ key: String) -> String {
        lock.lock(); defer { lock.unlock() }
        let lang = language
        if cache?.language != lang {
            var table: [String: String] = [:]
            if lang != "en", let url = Bundle.main.url(forResource: lang, withExtension: "json"),
               let data = try? Data(contentsOf: url),
               let dict = try? JSONSerialization.jsonObject(with: data) as? [String: String] { table = dict }
            cache = (lang, table)
        }
        return cache?.table[key] ?? key
    }
}

/// Translate a UI string. tr("Opened {0} times", n)
nonisolated func tr(_ key: String, _ args: Any?...) -> String {
    var s = L10n.lookup(key)
    for (i, a) in args.enumerated() {
        s = s.replacingOccurrences(of: "{\(i)}", with: a.map { "\($0)" } ?? "")
    }
    return s
}

/// A value from the server (a role, a status, a gender) shown as a word: trv("accepted") → "Aceptado".
nonisolated func trv(_ v: String?) -> String {
    guard let v, let first = v.first else { return "" }
    return tr(first.uppercased() + v.dropFirst().replacingOccurrences(of: "_", with: " "))
}

/// "Rivera family" → "Familia Rivera" / "Rivera 家".
nonisolated func familyName(_ name: String) -> String {
    name.hasSuffix(" family") ? tr("{0} family", String(name.dropLast(7))) : name
}

/// "1 player" / "3 players": each form is its own key so every language gets a whole phrase.
nonisolated func trn(_ n: Int, _ one: String, _ many: String, _ args: Any?...) -> String {
    let all: [Any?] = n == 1 ? args : [n] + args
    var s = L10n.lookup(n == 1 ? one : many)
    for (i, a) in all.enumerated() { s = s.replacingOccurrences(of: "{\(i)}", with: a.map { "\($0)" } ?? "") }
    return s
}
