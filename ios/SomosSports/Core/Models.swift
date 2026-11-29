import Foundation
import SwiftUI

// Mirrors web/src/lib/types.ts and docs/API.md.

nonisolated enum Tier: String, Codable, Sendable { case child, teen, adult }
nonisolated enum EventType: String, Codable, Sendable, CaseIterable { case game, practice, tournament, expo, event }
nonisolated enum RsvpStatus: String, Codable, Sendable, CaseIterable { case yes, no, maybe }
nonisolated enum FeedScope: String, Codable, Sendable { case household, player, team, mine }
nonisolated enum ChannelKind: String, Codable, Sendable { case team, parents, announcements, direct, org }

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
    /// Chosen language (en, es, zh), or nil to follow the device.
    var locale: String? = nil
    var preferences: Preferences
    /// The app icon they picked ("classic", "soccer"…).
    var appIcon: String? = nil

    /// A kid's or teen's own login: joining teams, payments, subbing and leagues are for their parents.
    var isKidLogin: Bool { playerId != nil && tier != .adult }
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
    /// Open join requests from Discover (coaches only). Optional for older servers.
    let pendingRequests: Int?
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
    /// Whether the staff code makes coaches or team managers.
    var staffInviteRole: String? = nil
    /// Whether families may post clips of this team's games publicly.
    var publicClips: Bool? = nil
    /// Families an import brought in (coaches only): how many have linked an account.
    let families: TeamFamilies?
    // Public listing. Optional so an older server still decodes.
    let listed: Bool?
    let recruiting: Bool?
    let level: TeamLevel?
    let gender: TeamGender?
    let city: String?
    let about: String?
    let pendingRequests: Int?
}

/// A team as Discover shows it: its own details, never its players.
nonisolated struct DiscoverTeam: Codable, Sendable, Hashable, Identifiable {
    struct Request: Codable, Sendable, Hashable { let playerId: String; let status: String }
    let id: String
    let name: String
    let sport: String
    let season: String
    let ageGroup: String?
    let gender: TeamGender?
    let level: TeamLevel
    let city: String?
    let about: String?
    let color: String
    let clubName: String?
    let recruiting: Bool
    let rosterCount: Int
    let coaches: [String]
    let myPlayerIds: [String]
    let requests: [Request]

    func pending(_ playerId: String) -> Bool { requests.contains { $0.playerId == playerId && $0.status == "pending" } }
}

nonisolated struct DiscoverResponse: Codable, Sendable {
    struct SportCount: Codable, Sendable, Hashable, Identifiable { let id: String; let label: String; let count: Int }
    let teams: [DiscoverTeam]
    let sports: [SportCount]
}

nonisolated struct JoinRequest: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let teamId: String
    let playerId: String
    let playerName: String
    let age: Int
    let requestedBy: String?
    let message: String?
    let status: String
    let createdAt: Date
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
    /// League game: the match this is one side of.
    var matchId: String? = nil
    /// One of your players is subbing on another team's event.
    var asSub: Bool? = nil
    /// The trip (hotel, rooms, flights) the team posted for this event.
    var tripId: String? = nil
    /// A trip was posted, or it's over three hours' drive from home.
    var travel: Bool? = nil
    /// Rough drive from home in minutes, when both addresses are known.
    var driveMinutes: Int? = nil
    let updatedAt: Date

    var isCancelled: Bool { status == "cancelled" }
    /// Replies close once it starts.
    var hasStarted: Bool { startsAt <= .now }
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
    var matchId: String? = nil
    var asSub: Bool? = nil
    var tripId: String? = nil
    var travel: Bool? = nil
    var driveMinutes: Int? = nil
    let rsvps: [RsvpRow]
    let counts: RsvpCounts
    let rides: [Ride]
    let canDrive: Bool

    var isCancelled: Bool { status == "cancelled" }
    /// Replies close once it starts.
    var hasStarted: Bool { startsAt <= .now }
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
    /// Who else can read this, or why messages can't be removed.
    var notice: String? = nil
    /// Players under 18 are in it: messages can't be removed.
    var minors: Bool? = nil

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
    var deleted: Bool? = nil
    /// Photos and documents sent with the message.
    var attachments: [Attachment]? = nil

    var photos: [Attachment] { (attachments ?? []).filter { $0.kind == "photo" } }
    var files: [Attachment] { (attachments ?? []).filter { $0.kind == "file" } }
}

/// A photo or document sent in chat. `url` is signed and works for a day.
nonisolated struct Attachment: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let kind: String
    let name: String
    let type: String
    let size: Int
    let url: String
}

/// A conversation's info screen: what's been shared, then who's in it.
nonisolated struct ChannelInfo: Codable, Sendable, Hashable {
    struct Item: Codable, Sendable, Hashable, Identifiable {
        let id: String
        let kind: String
        let name: String
        let type: String
        let size: Int
        let url: String
        let messageId: String
        let senderName: String?
        let createdAt: Date
        var attachment: Attachment { Attachment(id: id, kind: kind, name: name, type: type, size: size, url: url) }
    }
    struct Link: Codable, Sendable, Hashable, Identifiable {
        var id: String { url }
        let url: String
        let title: String
        let path: String?
        let messageId: String
        let senderName: String?
        let createdAt: Date
    }
    struct Member: Codable, Sendable, Hashable, Identifiable {
        let id: String
        let name: String
        let role: String
        let you: Bool
    }
    let photos: [Item]
    let files: [Item]
    let links: [Link]
    let members: [Member]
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
    /// The page this opens, e.g. /forms/frm_1?player=ply_2.
    var path: String? = nil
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

// MARK: - Today

nonisolated struct TodayEvent: Decodable, Sendable, Hashable, Identifiable {
    let event: TeamEvent
    let liveStreams: Int
    let recordings: Int
    let canGoLive: Bool
    let asSub: Bool
    let score: LiveScore?
    var id: String { event.id }
    private enum K: String, CodingKey { case liveStreams, recordings, canGoLive, asSub, score }
    init(from decoder: Decoder) throws {
        event = try TeamEvent(from: decoder)
        let c = try decoder.container(keyedBy: K.self)
        liveStreams = try c.decode(Int.self, forKey: .liveStreams)
        recordings = try c.decode(Int.self, forKey: .recordings)
        canGoLive = try c.decode(Bool.self, forKey: .canGoLive)
        asSub = try c.decode(Bool.self, forKey: .asSub)
        score = try c.decodeIfPresent(LiveScore.self, forKey: .score)
    }
}

nonisolated struct LiveNow: Codable, Sendable, Hashable, Identifiable {
    var id: String { streamId }
    let streamId: String
    let eventId: String
    let title: String
    let teamName: String
    let teamColor: String
    let startedBy: String?
    let startedAt: Date
}

nonisolated struct TodayResponse: Decodable, Sendable {
    struct Pending: Codable, Sendable, Hashable { let joinRequests: Int; let subOffers: Int; let refRequests: Int; let divisionRequests: Int }
    let events: [TodayEvent]
    let refGames: [RefGame]
    /// Ticketed events today that you can scan tickets for.
    var scanEvents: [ScanEvent]? = nil
    let liveNow: [LiveNow]
    let openSubRequests: Int
    let pending: Pending
    let needs: [NeedsAnswer]
    let kids: [KidRef]
}

// MARK: - Refs

nonisolated struct RefProfile: Codable, Sendable, Hashable, Identifiable {
    var id: String { userId }
    let userId: String
    let name: String
    let sports: [String]
    let city: String?
    let bio: String?
    let available: Bool
}

nonisolated struct RefGame: Codable, Sendable, Hashable, Identifiable {
    struct RosterPlayer: Codable, Sendable, Hashable { let firstName: String; let lastName: String; let jersey: String? }
    struct RefTeam: Codable, Sendable, Hashable, Identifiable { let id: String; let name: String; let color: String; let coaches: [String]; let roster: [RosterPlayer] }
    struct OtherRef: Codable, Sendable, Hashable { let name: String; let role: String }
    var id: String { assignmentId }
    let assignmentId: String
    let role: String
    let status: String
    let assignedBy: String?
    let orgName: String?
    let note: String?
    let sport: String
    let title: String
    let startsAt: Date
    let endsAt: Date
    let locationName: String?
    let address: String?
    let mapsUrl: String?
    let teams: [RefTeam]
    let otherRefs: [OtherRef]
}

nonisolated struct RefsMe: Codable, Sendable { let profile: RefProfile?; let games: [RefGame] }

nonisolated struct EventRef: Codable, Sendable, Hashable, Identifiable { let id: String; let userId: String; let name: String; let role: String; let status: String }

// MARK: - Subs

nonisolated struct SubOffer: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let playerId: String
    let playerName: String
    let age: Int
    let offeredBy: String?
    let message: String?
    let status: String
    let createdAt: Date
}

nonisolated struct SubRequest: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let eventId: String
    let teamId: String
    let teamName: String
    let teamColor: String
    let sport: String
    let ageGroup: String?
    let gender: String?
    let city: String?
    let title: String
    let startsAt: Date
    let endsAt: Date
    let locationName: String?
    let spots: Int
    let filled: Int
    let position: String?
    let note: String?
    let status: String
    let offers: [SubOffer]
    let canDecide: Bool
}

// MARK: - Game video

nonisolated struct StreamMarker: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let atSeconds: Double
    let kind: String
    let label: String?
    let playerId: String?
    let playerName: String?
    let visibility: String
    let createdBy: String?
    let mine: Bool
}

nonisolated struct Clip: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let streamId: String
    let eventId: String
    let startSeconds: Double
    let endSeconds: Double
    let title: String?
    let status: String
    let playbackUrl: String?
    let downloadUrl: String?
    let createdBy: String?
    let createdAt: Date
}

nonisolated struct Ingest: Codable, Sendable, Hashable { let rtmpUrl: String?; let streamKey: String?; let whipUrl: String? }

/// A parent's live stream of a game, and its recording afterwards. ("Stream" clashes with Foundation.)
nonisolated struct GameStream: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let eventId: String
    let title: String?
    let startedBy: String?
    let status: String
    let startedAt: Date
    let endedAt: Date?
    let durationSeconds: Double?
    let playbackUrl: String?
    let ingest: Ingest?
    let mine: Bool
    let markers: [StreamMarker]
    let clips: [Clip]
}

nonisolated struct GameVideo: Codable, Sendable, Hashable {
    struct VideoPlayerRef: Codable, Sendable, Hashable, Identifiable { let id: String; let firstName: String; let mine: Bool }
    let eventId: String
    let title: String
    let teamId: String
    let sport: String
    let startsAt: Date
    let endsAt: Date
    let canGoLive: Bool
    let goLiveReason: String?
    let canTag: Bool
    let streamingAvailable: Bool
    let provider: String?
    let streams: [GameStream]
    let players: [VideoPlayerRef]
}

nonisolated struct ProfilePost: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let userId: String
    let userName: String
    let caption: String?
    let visibility: String
    let clip: Clip
    let eventTitle: String
    let createdAt: Date
    let mine: Bool
    /// The poster, or a coach of the team whose video it's from.
    var canRemove: Bool? = nil
}

nonisolated struct Profile: Codable, Sendable, Hashable {
    let userId: String
    let name: String
    let householdName: String?
    let isRef: Bool
    let posts: [ProfilePost]
}

// MARK: - Organizations and leagues

nonisolated struct OrgSummary: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let kind: String
    let city: String?
    let about: String?
    let roles: [String]
    let leagueCount: Int
}

nonisolated struct DivisionTeam: Codable, Sendable, Hashable, Identifiable {
    var id: String { teamId }
    let teamId: String
    let name: String
    let color: String
    let status: String
    let seed: Int?
    let wins: Int
    let losses: Int
    let ties: Int
    let mine: Bool
    var ineligible: Int? = nil
    var fee: String? = nil
}

nonisolated struct MatchSide: Codable, Sendable, Hashable { let teamId: String?; let name: String?; let color: String?; let score: Int? }

nonisolated struct LeagueMatch: Codable, Sendable, Hashable, Identifiable {
    struct MatchRef: Codable, Sendable, Hashable { var id: String? = nil; let userId: String; let name: String; let role: String; let status: String }
    let id: String
    let divisionId: String
    let round: Int
    let slot: Int
    let roundName: String
    let home: MatchSide
    let away: MatchSide
    let startsAt: Date?
    let endsAt: Date?
    let locationName: String?
    let address: String?
    let status: String
    let winnerTeamId: String?
    let refs: [MatchRef]
    var bothKnown: Bool { home.teamId != nil && away.teamId != nil }
    func label(_ side: MatchSide) -> String { side.name ?? (status == "final" && side.teamId == nil ? tr("Bye") : tr("TBD")) }
}

nonisolated struct Division: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let leagueId: String
    let name: String
    let ageGroup: String?
    let gender: String
    let format: String
    let maxTeams: Int?
    let teams: [DivisionTeam]
    let matches: [LeagueMatch]
    let scheduled: Bool
    var feeCents: Int? = nil
    var bornAfter: String? = nil
    var bornBefore: String? = nil
    var standings: [StandingRow]? = nil
    var freeAgents: Int? = nil
}

nonisolated struct League: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let orgId: String
    let orgName: String
    let name: String
    let sport: String
    let season: String
    let registrationOpen: Bool
    let divisions: [Division]
    let canManage: Bool
    /// League-wide forms (waivers) and how many have signed: for organization admins.
    var forms: [LeagueForm]? = nil
}

nonisolated struct OrgDetail: Codable, Sendable, Hashable, Identifiable {
    struct Staff: Codable, Sendable, Hashable { let userId: String; let name: String; let role: String }
    let id: String
    let name: String
    let kind: String
    let city: String?
    let about: String?
    let roles: [String]
    let leagueCount: Int
    let leagues: [League]
    let canManage: Bool
    let staff: [Staff]
    var isAdmin: Bool? = nil
    var slug: String? = nil
    var `public`: Bool? = nil
    /// Admins and ticketing staff run venues and ticket sales.
    var canTicket: Bool? = nil
    /// Admins, ticketing staff and scanners check tickets in.
    var canScan: Bool? = nil
    var venues: [VenueSummary]? = nil
    var playerFee: OrgPlayerFee? = nil
}

/// An organization's per-player registration: one payment covers any of its teams until `until`.
nonisolated struct OrgPlayerFee: Codable, Sendable, Hashable {
    let feeCents: Int?
    let until: Date?
    /// This period's charge with every player's line (admins only).
    var charge: Charge?

    var isActive: Bool { feeCents != nil && (until ?? .distantPast) > .now }
}

nonisolated struct TeamDivision: Codable, Sendable, Hashable, Identifiable {
    var id: String { divisionId }
    let divisionId: String
    let divisionName: String
    let leagueName: String
    let orgName: String
    let status: String?
}

nonisolated struct LeagueForm: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let kind: String
    let title: String
    let done: Int
    let total: Int
}
