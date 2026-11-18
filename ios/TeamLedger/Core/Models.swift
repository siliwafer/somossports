import Foundation
import SwiftUI

// Mirrors web/src/lib/types.ts and docs/API.md.

nonisolated enum Tier: String, Codable, Sendable { case child, teen, adult }
nonisolated enum EventType: String, Codable, Sendable, CaseIterable { case game, practice, tournament, event }
nonisolated enum RsvpStatus: String, Codable, Sendable, CaseIterable { case yes, no, maybe }
nonisolated enum FeedScope: String, Codable, Sendable { case household, player, team, mine }
nonisolated enum ChannelKind: String, Codable, Sendable { case team, parents, announcements, direct }

nonisolated struct Preferences: Codable, Sendable, Hashable {
    var notifyChanges: Bool
    var notifyChat: Bool
    var notifyReminders: Bool
}

nonisolated struct User: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let email: String
    var name: String
    let householdId: String?
    let playerId: String?
    /// False until the address is confirmed from the emailed link.
    let emailVerified: Bool?
    let tier: Tier
    let isGuardian: Bool
    let canMessage: Bool
    var preferences: Preferences
}

nonisolated struct ClubRef: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let roles: [String]
}

nonisolated struct MeResponse: Codable, Sendable { let user: User; let clubs: [ClubRef] }
nonisolated struct AuthResponse: Codable, Sendable { let token: String; let user: User }

nonisolated struct PlayerTeam: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let sport: String
    let jersey: String?
}

nonisolated struct Player: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let householdId: String
    let firstName: String
    let lastName: String
    let birthdate: String
    let age: Int
    let tier: Tier
    let color: String
    let hasLogin: Bool
    let loginEmail: String?
    let consentVerified: Bool
    /// An under-13 login is waiting for the guardian to confirm consent by email.
    let consentPending: Bool?
    let teams: [PlayerTeam]
}

nonisolated struct Guardian: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let email: String
    let phone: String?
}

nonisolated struct Household: Codable, Sendable, Hashable {
    let id: String
    let name: String
    let guardians: [Guardian]
    let players: [Player]
}

nonisolated struct TeamSummary: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let sport: String
    let season: String
    let ageGroup: String?
    let color: String
    let clubId: String?
    let clubName: String?
    let access: String
    let canManage: Bool
    let myPlayerIds: [String]
    let rosterCount: Int
}

nonisolated struct RosterEntry: Codable, Sendable, Hashable, Identifiable {
    var id: String { playerId }
    let playerId: String
    let firstName: String
    let lastName: String
    let jersey: String?
    let position: String?
    let age: Int
    let guardians: [NamedRef]
}

nonisolated struct NamedRef: Codable, Sendable, Hashable, Identifiable { let id: String; let name: String }

nonisolated struct StaffEntry: Codable, Sendable, Hashable, Identifiable {
    var id: String { userId }
    let userId: String
    let name: String
    let role: String
}

nonisolated struct Team: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let sport: String
    let season: String
    let ageGroup: String?
    let color: String
    let clubName: String?
    let access: String
    let canManage: Bool
    let myPlayerIds: [String]
    let rosterCount: Int
    let timezone: String
    let roster: [RosterEntry]
    let staff: [StaffEntry]
    let familyInviteCode: String?
    let staffInviteCode: String?
}

nonisolated struct EventPlayer: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let firstName: String
    let color: String
    var rsvp: RsvpStatus?
    let canRsvp: Bool
}

nonisolated struct Conflict: Codable, Sendable, Hashable { let eventId: String; let displayTitle: String }

nonisolated struct TeamEvent: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let teamId: String
    let teamName: String
    let teamColor: String
    let sport: String
    let type: EventType
    let title: String?
    let opponent: String?
    let homeAway: String?
    let startsAt: Date
    let endsAt: Date
    let arriveAt: Date?
    let locationName: String?
    let address: String?
    let mapsUrl: String?
    let notes: String?
    let status: String
    let cancelReason: String?
    let displayTitle: String
    var players: [EventPlayer]
    let conflicts: [Conflict]
    let drivers: [String]
    let canManage: Bool
    let updatedAt: Date

    var isCancelled: Bool { status == "cancelled" }
    /// The colour stripe: first kid's colour, or the team colour for staff views.
    var accent: Color { Color(hex: players.first?.color ?? teamColor) }
}

nonisolated struct RsvpRow: Codable, Sendable, Hashable, Identifiable {
    var id: String { playerId }
    let playerId: String
    let firstName: String
    let lastName: String
    let status: RsvpStatus?
    let note: String?
    let present: Bool?
}

nonisolated struct RideSeat: Codable, Sendable, Hashable { let playerId: String; let firstName: String }

nonisolated struct Ride: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let driverId: String
    let driverName: String
    let direction: String
    let seats: Int
    let note: String?
    let passengers: [RideSeat]
    let seatsLeft: Int
    let isMine: Bool
}

nonisolated struct RsvpCounts: Codable, Sendable, Hashable { let yes: Int; let no: Int; let maybe: Int; let none: Int }

nonisolated struct EventDetail: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let teamId: String
    let teamName: String
    let teamColor: String
    let sport: String
    let type: EventType
    let title: String?
    let opponent: String?
    let homeAway: String?
    let startsAt: Date
    let endsAt: Date
    let arriveAt: Date?
    let locationName: String?
    let address: String?
    let mapsUrl: String?
    let notes: String?
    let status: String
    let cancelReason: String?
    let displayTitle: String
    let players: [EventPlayer]
    let conflicts: [Conflict]
    let drivers: [String]
    let canManage: Bool
    let rsvps: [RsvpRow]
    let counts: RsvpCounts
    let rides: [Ride]
    let canDrive: Bool

    var isCancelled: Bool { status == "cancelled" }
}

nonisolated struct LastMessage: Codable, Sendable, Hashable { let body: String; let senderName: String?; let createdAt: Date }
nonisolated struct ChannelMember: Codable, Sendable, Hashable, Identifiable { let id: String; let name: String; let reason: String }

nonisolated struct Channel: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let teamId: String?
    let teamName: String?
    let kind: ChannelKind
    let name: String
    let canPost: Bool
    let unread: Int
    let lastMessage: LastMessage?
    let members: [ChannelMember]?

    var hasGuardianCopy: Bool { members?.contains { $0.reason == "guardian_copy" } ?? false }
    var title: String { kind == .direct ? name : "\(teamName ?? "") · \(name)" }
}

nonisolated struct Message: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let seq: Int
    let channelId: String
    let senderId: String?
    let senderName: String?
    let body: String
    let system: Bool
    let createdAt: Date
}

nonisolated struct Contact: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let relation: String
    let tier: Tier
}

nonisolated struct CalendarFeed: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let scope: FeedScope
    let scopeId: String?
    let alarmMinutes: Int
    let httpsUrl: String
    let webcalUrl: String
    let googleUrl: String
    let outlookUrl: String
    let lastFetchedAt: Date?
}

nonisolated struct AppNotification: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let kind: String
    let title: String
    let body: String
    let eventId: String?
    let read: Bool
    let createdAt: Date
}

nonisolated struct NotificationsResponse: Codable, Sendable { let unread: Int; let items: [AppNotification] }
nonisolated struct InviteCode: Codable, Sendable { let code: String }
nonisolated struct AcceptResult: Codable, Sendable { let teamId: String?; let householdId: String? }

nonisolated extension Color {
    /// "#rrggbb" → Color
    init(hex: String) {
        var value: UInt64 = 0
        Scanner(string: hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))).scanHexInt64(&value)
        self.init(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }
}

/// Typed navigation values so stacks can push both teams and events.
nonisolated struct EventRoute: Hashable, Sendable { let id: String }
nonisolated struct TeamRoute: Hashable, Sendable { let id: String }
