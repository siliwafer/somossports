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

    static let all: [Sport] = [
        Sport(id: "soccer", label: tr("Soccer"), symbol: "soccerball", game: "Game", solo: false),
        Sport(id: "basketball", label: tr("Basketball"), symbol: "basketball", game: "Game", solo: false),
        Sport(id: "baseball", label: tr("Baseball"), symbol: "baseball", game: "Game", solo: false),
        Sport(id: "softball", label: tr("Softball"), symbol: "figure.softball", game: "Game", solo: false),
        Sport(id: "volleyball", label: tr("Volleyball"), symbol: "volleyball", game: "Match", solo: false),
        Sport(id: "football", label: tr("Football"), symbol: "football", game: "Game", solo: false),
        Sport(id: "flag-football", label: tr("Flag football"), symbol: "figure.american.football", game: "Game", solo: false),
        Sport(id: "hockey", label: tr("Ice hockey"), symbol: "hockey.puck", game: "Game", solo: false),
        Sport(id: "field-hockey", label: tr("Field hockey"), symbol: "figure.field.hockey", game: "Game", solo: false),
        Sport(id: "lacrosse", label: tr("Lacrosse"), symbol: "figure.lacrosse", game: "Game", solo: false),
        Sport(id: "rugby", label: tr("Rugby"), symbol: "figure.rugby", game: "Match", solo: false),
        Sport(id: "cricket", label: tr("Cricket"), symbol: "cricket.ball", game: "Match", solo: false),
        Sport(id: "water-polo", label: tr("Water polo"), symbol: "figure.waterpolo", game: "Game", solo: false),
        Sport(id: "ultimate", label: tr("Ultimate"), symbol: "figure.disc.sports", game: "Game", solo: false),
        Sport(id: "handball", label: tr("Handball"), symbol: "figure.handball", game: "Match", solo: false),
        Sport(id: "futsal", label: tr("Futsal"), symbol: "figure.indoor.soccer", game: "Game", solo: false),
        Sport(id: "swimming", label: tr("Swimming"), symbol: "figure.pool.swim", game: "Meet", solo: true),
        Sport(id: "diving", label: tr("Diving"), symbol: "figure.pool.swim", game: "Meet", solo: true),
        Sport(id: "track", label: tr("Track & field"), symbol: "figure.track.and.field", game: "Meet", solo: true),
        Sport(id: "cross-country", label: tr("Cross country"), symbol: "figure.run", game: "Meet", solo: true),
        Sport(id: "tennis", label: tr("Tennis"), symbol: "figure.tennis", game: "Match", solo: true),
        Sport(id: "pickleball", label: tr("Pickleball"), symbol: "figure.pickleball", game: "Match", solo: true),
        Sport(id: "table-tennis", label: tr("Table tennis"), symbol: "figure.table.tennis", game: "Match", solo: true),
        Sport(id: "badminton", label: tr("Badminton"), symbol: "figure.badminton", game: "Match", solo: true),
        Sport(id: "golf", label: tr("Golf"), symbol: "figure.golf", game: "Tournament", solo: true),
        Sport(id: "gymnastics", label: tr("Gymnastics"), symbol: "figure.gymnastics", game: "Meet", solo: true),
        Sport(id: "cheer", label: tr("Cheer"), symbol: "megaphone", game: "Competition", solo: false),
        Sport(id: "dance", label: tr("Dance"), symbol: "figure.dance", game: "Competition", solo: false),
        Sport(id: "wrestling", label: tr("Wrestling"), symbol: "figure.wrestling", game: "Meet", solo: true),
        Sport(id: "martial-arts", label: tr("Martial arts"), symbol: "figure.martial.arts", game: "Tournament", solo: true),
        Sport(id: "fencing", label: tr("Fencing"), symbol: "figure.fencing", game: "Tournament", solo: true),
        Sport(id: "rowing", label: tr("Rowing"), symbol: "figure.rower", game: "Regatta", solo: false),
        Sport(id: "cycling", label: tr("Cycling"), symbol: "figure.outdoor.cycle", game: "Race", solo: true),
        Sport(id: "skiing", label: tr("Skiing"), symbol: "figure.skiing.downhill", game: "Race", solo: true),
        Sport(id: "figure-skating", label: tr("Figure skating"), symbol: "figure.skating", game: "Competition", solo: true),
        Sport(id: "climbing", label: tr("Climbing"), symbol: "figure.climbing", game: "Competition", solo: true),
        Sport(id: "equestrian", label: tr("Equestrian"), symbol: "figure.equestrian.sports", game: "Show", solo: true),
        Sport(id: "bowling", label: tr("Bowling"), symbol: "figure.bowling", game: "Match", solo: false),
        Sport(id: "esports", label: tr("Esports"), symbol: "gamecontroller", game: "Match", solo: false),
    ].map { Sport(id: $0.id, label: tr($0.label), symbol: $0.symbol, game: tr($0.game), solo: $0.solo) }

    private static let byId = Dictionary(uniqueKeysWithValues: all.map { ($0.id, $0) })

    /// The catalogue entry, or a generic one for a sport typed by hand.
    static func of(_ id: String) -> Sport {
        if let s = byId[id] { return s }
        let label = id.prefix(1).uppercased() + id.dropFirst().replacingOccurrences(of: "-", with: " ")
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
