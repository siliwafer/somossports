import Foundation

// Private player profiles, trips and scouts. Same shapes as the web app's src/lib/types.ts.

nonisolated struct ProfileTeam: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let sport: String
    let color: String
    let shared: Bool
    /// Their number on that team.
    var jersey: String? = nil
}

/// A player's private details: only the player, their family, and staff of teams they shared with see these.
nonisolated struct PlayerProfile: Codable, Sendable, Hashable {
    let playerId: String
    let firstName: String
    let lastName: String
    let email: String?
    let phone: String?
    let school: String?
    let gradDate: String?
    let gpa: Double?
    /// Instagram username, without the @.
    var instagram: String? = nil
    let photoUrl: String?
    let canEdit: Bool
    let teams: [ProfileTeam]
}

nonisolated struct RosterProfile: Codable, Sendable, Hashable, Identifiable {
    var id: String { playerId }
    let playerId: String
    let firstName: String
    let lastName: String
    let jersey: String?
    let position: String?
    let birthdate: String
    let shared: Bool
    let email: String?
    let phone: String?
    let school: String?
    let gradDate: String?
    let gpa: Double?
    let photoUrl: String?
}

nonisolated struct TripPerson: Codable, Sendable, Hashable, Identifiable {
    var id: String { playerId }
    let playerId: String
    let name: String
}

nonisolated struct TripRoom: Codable, Sendable, Hashable, Identifiable {
    var id: String
    var name: String
    var chaperone: String?
    var playerIds: [String]
    var people: [TripPerson]
}

nonisolated struct TripFlight: Codable, Sendable, Hashable, Identifiable {
    var id: String
    var airline: String?
    var number: String?
    var from: String?
    var to: String?
    var departsAt: Date?
    var arrivesAt: Date?
    var notes: String?
    var everyone: Bool
    var playerIds: [String]
    var people: [TripPerson]
}

nonisolated struct TripChaperone: Codable, Sendable, Hashable {
    var name: String
    var phone: String?
    var role: String?
}

nonisolated struct TripHotel: Codable, Sendable, Hashable {
    var name: String?
    var address: String?
    var phone: String?
    var checkIn: Date?
    var checkOut: Date?
}

nonisolated struct TripEventRef: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let startsAt: Date
    let label: String
}

nonisolated struct Trip: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let teamId: String
    let title: String
    let notes: String?
    let hotel: TripHotel?
    let rooms: [TripRoom]
    let flights: [TripFlight]
    let chaperones: [TripChaperone]
    let eventIds: [String]
    let events: [TripEventRef]
    let roster: [TripPerson]
    var travelers: [TripPerson] = []
    var checklist: [TripCheckItem] = []
    var checkins: [TripCheckin] = []
    var chargeId: String? = nil
    var itinerary: [ItineraryItem] = []
    let canEdit: Bool
    let updatedAt: Date
}

nonisolated struct TripCheckMine: Codable, Sendable, Hashable { let playerId: String; let name: String; let checked: Bool }
nonisolated struct TripCheckItem: Codable, Sendable, Hashable, Identifiable { let id: String; let label: String; let done: Int; let mine: [TripCheckMine] }
nonisolated struct TripCheckin: Codable, Sendable, Hashable { let playerId: String; let name: String; let stage: String; let at: Date }
nonisolated struct ItineraryItem: Codable, Sendable, Hashable {
    let kind: String
    let at: Date
    let title: String
    let detail: String?
    let eventId: String?
    let driveMinutes: Int?
    let leaveAt: Date?
}

nonisolated struct ProfileLink: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let url: String
    let recipientName: String
    let recipientOrg: String?
    let recipientEmail: String?
    let views: Int
    let lastViewedAt: Date?
    let active: Bool
}
nonisolated struct ShareableClip: Codable, Sendable, Hashable, Identifiable { let id: String; let title: String; let eventLabel: String; let seconds: Int; let tagged: Bool }
nonisolated struct ScoutOption: Codable, Sendable, Hashable, Identifiable { let id: String; let name: String; let organization: String?; let email: String?; let event: String }
nonisolated struct SentCount: Codable, Sendable { let sent: Int }

nonisolated struct TripEnvelope: Codable, Sendable { let trip: Trip? }

nonisolated struct Scout: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let eventId: String
    let name: String
    let organization: String?
    let title: String?
    let email: String?
    let notes: String?
}

nonisolated struct ScoutList: Codable, Sendable { let scouts: [Scout]; let canEdit: Bool }
