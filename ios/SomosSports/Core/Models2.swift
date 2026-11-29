import Foundation

// Models for roles and organizer mode, payments, live scores, forms,
// public league pages, drive times and safer chat. Same shapes as the
// web app's src/lib/types.ts.

// MARK: - Roles

nonisolated struct OrgRef: Codable, Sendable, Hashable, Identifiable { let id: String; let name: String }

nonisolated struct SetupStep: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let role: String
    let title: String
    let detail: String
    let href: String
    let done: Bool
}

nonisolated struct MyRoles: Codable, Sendable, Hashable {
    let picked: [String]
    let roles: [String]
    let onboarded: Bool
    let orgs: [OrgRef]
    let selfPlayerId: String?
    let homeAddress: String?
    let setup: [SetupStep]
}

nonisolated struct NeedsAnswer: Codable, Sendable, Hashable, Identifiable {
    let kind: String
    let id: String
    let title: String
    let detail: String
    let playerId: String?
    let playerName: String?
    let color: String?
    let eventId: String?
    let startsAt: Date?
    let amountCents: Int?
    let href: String
}

nonisolated struct KidRef: Codable, Sendable, Hashable, Identifiable { let id: String; let firstName: String; let color: String }

nonisolated struct SubAvailability: Codable, Sendable, Hashable {
    var available: Bool
    var playerId: String?
    var sports: [String]
    var positions: String?
    var city: String?
    var maxMiles: Int?
}

nonisolated struct AvailableSub: Codable, Sendable, Hashable, Identifiable {
    var id: String { userId }
    let userId: String
    let name: String
    let playerId: String
    let age: Int
    let sports: [String]
    let positions: String?
    let city: String?
}

nonisolated struct FreeAgent: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let divisionId: String
    let divisionName: String
    let leagueName: String
    let orgName: String
    let playerId: String
    let playerName: String
    let age: Int
    let positions: String?
    let note: String?
    let status: String
    let teamId: String?
    let teamName: String?
    let mine: Bool
}

// MARK: - Organizer mode

nonisolated struct OrgGame: Codable, Sendable, Hashable, Identifiable {
    struct Side: Codable, Sendable, Hashable { let teamId: String; let name: String; let color: String }
    struct Ref: Codable, Sendable, Hashable { let name: String; let status: String }
    struct Live: Codable, Sendable, Hashable { let home: Int; let away: Int; let period: String? }
    var id: String { matchId }
    let matchId: String
    let divisionId: String
    let divisionName: String
    let leagueName: String
    let sport: String
    let round: Int
    let startsAt: Date?
    let endsAt: Date?
    let locationName: String?
    let address: String?
    let home: Side?
    let away: Side?
    let homeScore: Int?
    let awayScore: Int?
    let status: String
    let refs: [Ref]
    let live: Live?
    var label: String { tr("{0} vs. {1}", home?.name ?? tr("TBD"), away?.name ?? tr("TBD")) }
}

nonisolated struct OrgToday: Codable, Sendable {
    struct Org: Codable, Sendable, Hashable { let id: String; let name: String; let slug: String?; let `public`: Bool }
    struct Registration: Codable, Sendable, Hashable, Identifiable {
        var id: String { divisionId + teamId }
        let divisionId: String
        let divisionName: String
        let leagueName: String
        let teamId: String
        let teamName: String
    }
    struct Unpaid: Codable, Sendable, Hashable { let count: Int; let cents: Int }
    let org: Org
    let games: [OrgGame]
    let scoresToEnter: [OrgGame]
    let needRefs: [OrgGame]
    let registrations: [Registration]
    let freeAgents: [FreeAgent]
    let unpaid: Unpaid
    let channelId: String?
}

nonisolated struct OrgSchedule: Codable, Sendable {
    let locations: [String]
    let games: [OrgGame]
}

// MARK: - Payments

nonisolated struct PaymentLine: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let chargeId: String
    let kind: String
    let title: String
    let payer: String
    let householdId: String?
    let teamId: String?
    let playerName: String?
    let amountCents: Int
    let status: String
    let method: String?
    let paidAt: Date?
    let dueAt: Date?
    let from: String
    let canPay: Bool
}

nonisolated struct Charge: Codable, Sendable, Hashable, Identifiable {
    struct Totals: Codable, Sendable, Hashable { let dueCents: Int; let paidCents: Int; let lines: Int; let paidLines: Int }
    let id: String
    let kind: String
    let title: String
    let note: String?
    let amountCents: Int
    let dueAt: Date?
    let teamId: String?
    let teamName: String?
    let totals: Totals
    let lines: [PaymentLine]
    let canManage: Bool
}

nonisolated struct MyPayments: Codable, Sendable {
    let provider: String?
    let due: [PaymentLine]
    let paid: [PaymentLine]
}

nonisolated struct CheckoutURL: Codable, Sendable { let url: String }

func money(_ cents: Int) -> String {
    cents % 100 == 0 ? "$\(cents / 100)" : String(format: "$%.2f", Double(cents) / 100)
}

// MARK: - Live score and stats

nonisolated struct StatKind: Codable, Sendable, Hashable, Identifiable { let id: String; let label: String; let points: Int }

nonisolated struct LiveScore: Codable, Sendable, Hashable {
    let eventId: String
    let us: Int
    let them: Int
    let period: String?
    let status: String
    let teamName: String
    let opponent: String?
    var isLive: Bool { status == "live" }
}

nonisolated struct StatEntry: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let playerId: String?
    let playerName: String?
    let side: String
    let stat: String
    let points: Int
    let period: String?
    let createdAt: Date
}

nonisolated struct GameSheet: Codable, Sendable, Hashable {
    struct Player: Codable, Sendable, Hashable, Identifiable { let id: String; let firstName: String; let lastName: String; let jersey: String? }
    struct Person: Codable, Sendable, Hashable, Identifiable { let id: String; let name: String }
    let eventId: String
    let sport: String
    let score: LiveScore?
    let canKeep: Bool
    let scorekeeper: Person?
    let kinds: [StatKind]
    let periods: [String]
    let players: [Player]
    let stats: [StatEntry]
    let recap: String?
    let helpers: [Person]
}

nonisolated struct TeamStats: Codable, Sendable, Hashable {
    struct Record: Codable, Sendable, Hashable { let w: Int; let l: Int; let t: Int }
    struct Row: Codable, Sendable, Hashable, Identifiable {
        var id: String { playerId }
        let playerId: String
        let name: String
        let jersey: String?
        let games: Int
        let points: Int
        let totals: [String: Int]
    }
    let teamId: String
    let record: Record
    let kinds: [StatKind]
    let players: [Row]
}

nonisolated struct StandingRow: Codable, Sendable, Hashable, Identifiable {
    var id: String { teamId }
    let teamId: String
    let teamName: String
    let played: Int
    let w: Int
    let l: Int
    let t: Int
    let pf: Int
    let pa: Int
    let diff: Int
    let pts: Int
}

// MARK: - Forms

/// type: text, longtext, yesno, date or checkbox ("I agree…" ticked, answer "yes").
nonisolated struct FormField: Codable, Sendable, Hashable, Identifiable { var id: String; var label: String; var type: String; var required: Bool }

/// One of your players' signed copies of a form.
nonisolated struct FormSigned: Codable, Sendable, Hashable, Identifiable {
    var id: String { responseId }
    let responseId: String
    let playerId: String
    let playerName: String
    let signedAt: Date
    /// False for signatures from before sealed records.
    let sealed: Bool?
}

/// A waiver, medical or custom form ("Form" is taken by SwiftUI).
nonisolated struct TLForm: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let kind: String
    let title: String
    let body: String?
    let fields: [FormField]
    let teamId: String?
    let leagueId: String?
    let from: String
    let done: Int
    let total: Int
    let canManage: Bool
    /// Goes up with each edit.
    let version: Int?
    /// Staff can still change the text: nobody has signed it yet.
    let editable: Bool?
    /// On GET /forms/:id, what this family has signed (for their copies).
    let signed: [FormSigned]?
}

/// What a form fills in by itself for a player (FormDoc.autoFields).
nonisolated struct FormAuto: Codable, Sendable, Hashable { let player: String; let birthdate: String?; let team: String }

nonisolated struct FormTodo: Codable, Sendable, Hashable, Identifiable {
    var id: String { form.id + playerId }
    let form: TLForm
    let playerId: String
    let playerName: String
    let auto: FormAuto?
}

nonisolated struct FormResponse: Codable, Sendable, Hashable {
    let id: String
    let playerName: String
    let answers: [String: String]
    let signedName: String
    let signedBy: String?
    let signedAt: Date
    let sealed: Bool?
    /// When a public timestamp authority stamped it (nil until then, or for old signatures).
    let timestampedAt: String?
}

nonisolated struct FormStatus: Codable, Sendable, Hashable {
    struct Row: Codable, Sendable, Hashable, Identifiable { var id: String { playerId }; let playerId: String; let name: String; let response: FormResponse? }
    let form: TLForm
    let players: [Row]
}

/// GET /forms/templates/:kind, to start the editor from.
nonisolated struct FormTemplate: Codable, Sendable, Hashable { let kind: String; let title: String; let body: String?; let fields: [FormField] }

/// POST /forms/:id/responses answers with the form plus the new signature's id.
nonisolated struct FormSignResult: Decodable, Sendable { let responseId: String }

// MARK: - Drive times and chat safety

nonisolated struct DriveTime: Codable, Sendable, Hashable {
    let eventId: String
    let minutes: Int
    let km: Double
    let leaveAt: Date
    let arriveBy: Date
    let source: String
    let from: String
}

nonisolated struct MessageReport: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let messageId: String
    let channelId: String
    let channelName: String
    let body: String
    let senderName: String?
    let reporterName: String
    let reason: String
    let createdAt: Date
}

/// "45 min", "3 h", "12 h 30 min".
func durationText(_ minutes: Int) -> String {
    if minutes < 60 { return tr("{0} min", minutes) }
    let h = minutes / 60, m = minutes % 60
    return m == 0 ? tr("{0} h", h) : tr("{0} h {1} min", h, m)
}

/// Longer than this by car, "leave by" stops being useful: it's a trip.
let longDriveMinutes = 6 * 60

extension DriveTime {
    /// "Leave by 5:10 PM · 25 min with traffic", or just the drive for a long one.
    var summary: String {
        let drive = tr(source == "traffic" ? "{0} with traffic" : "{0} drive", durationText(minutes)) + (from == "home" ? tr(" from home") : "")
        if minutes > longDriveMinutes { return drive }
        let leave = leaveAt <= .now ? tr("Leave now") : tr("Leave by {0}", leaveAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))
        return "\(leave) · \(drive)"
    }
}
