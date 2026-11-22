import Foundation

/// Every sport TeamLedger knows by name; the same list as web/src/lib/sports.ts.
/// A team's sport is one of these ids, or any other name a coach typed.
nonisolated struct Sport: Hashable, Identifiable, Sendable {
    let id: String
    let label: String
    /// SF Symbol.
    let symbol: String
    /// What a competition is called: a soccer game, a swim meet, a tennis match.
    let game: String
    /// Athletes compete as individuals, so a meet may have no opponent.
    let solo: Bool

    private static let raw: [Sport] = [
        Sport(id: "soccer", label: "Soccer", symbol: "soccerball", game: "Game", solo: false),
        Sport(id: "basketball", label: "Basketball", symbol: "basketball", game: "Game", solo: false),
        Sport(id: "baseball", label: "Baseball", symbol: "baseball", game: "Game", solo: false),
        Sport(id: "softball", label: "Softball", symbol: "figure.softball", game: "Game", solo: false),
        Sport(id: "volleyball", label: "Volleyball", symbol: "volleyball", game: "Match", solo: false),
        Sport(id: "football", label: "Football", symbol: "football", game: "Game", solo: false),
        Sport(id: "flag-football", label: "Flag football", symbol: "figure.american.football", game: "Game", solo: false),
        Sport(id: "hockey", label: "Ice hockey", symbol: "hockey.puck", game: "Game", solo: false),
        Sport(id: "field-hockey", label: "Field hockey", symbol: "figure.field.hockey", game: "Game", solo: false),
        Sport(id: "lacrosse", label: "Lacrosse", symbol: "figure.lacrosse", game: "Game", solo: false),
        Sport(id: "rugby", label: "Rugby", symbol: "figure.rugby", game: "Match", solo: false),
        Sport(id: "cricket", label: "Cricket", symbol: "cricket.ball", game: "Match", solo: false),
        Sport(id: "water-polo", label: "Water polo", symbol: "figure.waterpolo", game: "Game", solo: false),
        Sport(id: "ultimate", label: "Ultimate", symbol: "figure.disc.sports", game: "Game", solo: false),
        Sport(id: "handball", label: "Handball", symbol: "figure.handball", game: "Match", solo: false),
        Sport(id: "futsal", label: "Futsal", symbol: "figure.indoor.soccer", game: "Game", solo: false),
        Sport(id: "swimming", label: "Swimming", symbol: "figure.pool.swim", game: "Meet", solo: true),
        Sport(id: "diving", label: "Diving", symbol: "figure.pool.swim", game: "Meet", solo: true),
        Sport(id: "track", label: "Track & field", symbol: "figure.track.and.field", game: "Meet", solo: true),
        Sport(id: "cross-country", label: "Cross country", symbol: "figure.run", game: "Meet", solo: true),
        Sport(id: "tennis", label: "Tennis", symbol: "figure.tennis", game: "Match", solo: true),
        Sport(id: "pickleball", label: "Pickleball", symbol: "figure.pickleball", game: "Match", solo: true),
        Sport(id: "table-tennis", label: "Table tennis", symbol: "figure.table.tennis", game: "Match", solo: true),
        Sport(id: "badminton", label: "Badminton", symbol: "figure.badminton", game: "Match", solo: true),
        Sport(id: "golf", label: "Golf", symbol: "figure.golf", game: "Tournament", solo: true),
        Sport(id: "gymnastics", label: "Gymnastics", symbol: "figure.gymnastics", game: "Meet", solo: true),
        Sport(id: "cheer", label: "Cheer", symbol: "megaphone", game: "Competition", solo: false),
        Sport(id: "dance", label: "Dance", symbol: "figure.dance", game: "Competition", solo: false),
        Sport(id: "wrestling", label: "Wrestling", symbol: "figure.wrestling", game: "Meet", solo: true),
        Sport(id: "martial-arts", label: "Martial arts", symbol: "figure.martial.arts", game: "Tournament", solo: true),
        Sport(id: "fencing", label: "Fencing", symbol: "figure.fencing", game: "Tournament", solo: true),
        Sport(id: "rowing", label: "Rowing", symbol: "figure.rower", game: "Regatta", solo: false),
        Sport(id: "cycling", label: "Cycling", symbol: "figure.outdoor.cycle", game: "Race", solo: true),
        Sport(id: "skiing", label: "Skiing", symbol: "figure.skiing.downhill", game: "Race", solo: true),
        Sport(id: "figure-skating", label: "Figure skating", symbol: "figure.skating", game: "Competition", solo: true),
        Sport(id: "climbing", label: "Climbing", symbol: "figure.climbing", game: "Competition", solo: true),
        Sport(id: "equestrian", label: "Equestrian", symbol: "figure.equestrian.sports", game: "Show", solo: true),
        Sport(id: "bowling", label: "Bowling", symbol: "figure.bowling", game: "Match", solo: false),
        Sport(id: "esports", label: "Esports", symbol: "gamecontroller", game: "Match", solo: false),
    ]
    /// In the app's current language.
    private var localized: Sport { Sport(id: id, label: tr(label), symbol: symbol, game: tr(game), solo: solo) }
    static var all: [Sport] { raw.map(\.localized) }

    private static let byId = Dictionary(uniqueKeysWithValues: raw.map { ($0.id, $0) })

    /// The catalogue entry, or a generic one for a sport typed by hand.
    static func of(_ id: String) -> Sport {
        if let s = byId[id] { return s.localized }
        let label = tr(id.prefix(1).uppercased() + id.dropFirst().replacingOccurrences(of: "-", with: " "))
        return Sport(id: id, label: label.isEmpty ? tr("Sport") : label, symbol: "sportscourt", game: tr("Game"), solo: false)
    }
}

enum TeamLevel: String, CaseIterable, Codable, Sendable {
    case rec, club, school, adult
    var label: String {
        switch self {
        case .rec: tr("Rec")
        case .club: tr("Club")
        case .school: tr("School")
        case .adult: tr("Adult")
        }
    }
    var hint: String {
        switch self {
        case .rec: tr("Community league: everyone plays, no tryouts")
        case .club: tr("Competitive or travel, usually with tryouts")
        case .school: tr("A school or after-school team")
        case .adult: tr("Grown-ups league")
        }
    }
}

enum TeamGender: String, CaseIterable, Codable, Sendable {
    case coed, girls, boys
    var label: String { tr(rawValue.capitalized) }
}
