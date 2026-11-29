import Foundation

/// A price tier. priceCents is what the viewer sees: the organization's price for staff, the total per ticket for buyers.
nonisolated struct TicketTier: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let priceCents: Int
    let color: String
    /// seating (priced by section), admission (general admission by count) or parking (a pass per vehicle).
    var kind: String = "seating"
    /// How many of an admission or parking type can sell; nil for no limit of its own.
    var capacity: Int? = nil
    var description: String? = nil
    /// On the sale page: how many are left (nil when unlimited, or for seating).
    var available: Int? = nil
}

nonisolated struct TicketEventSummary: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let orgId: String
    let orgName: String
    let venueId: String
    let venueName: String
    let title: String
    let startsAt: Date
    let doorsAt: Date?
    /// draft, on_sale, closed or cancelled.
    let status: String
    let code: String
    let matchId: String?
    let sold: Int
    /// nil when general admission has no limit.
    let capacity: Int?
    var parkingSold: Int? = nil
    var parkingCapacity: Int? = nil
    var hasChart: Bool? = nil
}

nonisolated struct TicketOrderSummary: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let buyerName: String
    let buyerEmail: String
    let status: String
    let count: Int
    /// The organization's take, never the buyer's total.
    let priceCents: Int
    let createdAt: Date
    let paidAt: Date?
}

nonisolated struct TicketSale: Codable, Sendable, Hashable {
    let tierId: String?
    let name: String
    let sold: Int
    let priceCents: Int
}

/// Staff view of a ticketed event: pricing, sales and orders at the organization's prices.
nonisolated struct TicketEventDetail: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let orgId: String
    let orgName: String
    let venueName: String
    let title: String
    let startsAt: Date
    let doorsAt: Date?
    let status: String
    let code: String
    let sold: Int
    let capacity: Int?
    var parkingSold: Int? = nil
    var parkingCapacity: Int? = nil
    var hasChart: Bool? = nil
    let description: String?
    let maxPerOrder: Int
    var admissionCapacity: Int? = nil
    let venue: VenueDetail
    let tiers: [TicketTier]
    let sectionTiers: [String: String]
    let seatTiers: [String: String?]
    let sales: [TicketSale]
    let grossCents: Int
    let orders: [TicketOrderSummary]
    let canManage: Bool
    var canScan: Bool? = nil
    var checkedIn: Int? = nil
    let paymentsReady: Bool
    /// Wristbands and badges they've asked us to order (admins and ticketing staff only).
    var supplyRequests: [SupplyRequest]? = nil
}

/// Wristbands, badges, cards or lanyards an organization asked Somos Sports to order for an event.
nonisolated struct SupplyRequest: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let kind: String
    let material: String
    let nfc: Bool
    let quantity: Int
    /// YYYY-MM-DD
    let needBy: String
    let status: String
    let staffNote: String?
}

/// The choices on the request form, as on the web (web/src/lib/supplies.ts).
nonisolated enum Supplies {
    static let kinds = ["wristband", "badge", "card", "lanyard"]
    static func kindLabel(_ k: String) -> String {
        switch k { case "wristband": tr("Wristbands"); case "badge": tr("Badges"); case "card": tr("Cards"); case "lanyard": tr("Lanyards"); default: k }
    }
    static func materials(_ kind: String) -> [String] {
        switch kind {
        case "wristband": ["tyvek", "vinyl", "silicone", "fabric", "not_sure"]
        case "badge": ["paper", "pvc", "not_sure"]
        case "card": ["pvc", "paper", "not_sure"]
        default: ["polyester", "not_sure"]
        }
    }
    static func materialLabel(_ m: String) -> String {
        switch m {
        case "tyvek": tr("Tyvek (paper-like, single use)")
        case "vinyl": tr("Vinyl (sturdier, single use)")
        case "silicone": tr("Silicone (reusable)")
        case "fabric": tr("Fabric (woven, for multi-day events)")
        case "paper": tr("Paper or card stock")
        case "pvc": tr("Plastic (PVC)")
        case "polyester": tr("Polyester")
        default: tr("Not sure: suggest one")
        }
    }
    static func statusLabel(_ s: String) -> String {
        switch s { case "submitted": tr("Submitted"); case "quoted": tr("Quoted"); case "ordered": tr("Ordered"); case "shipped": tr("Shipped"); case "done": tr("Delivered"); case "cancelled": tr("Cancelled"); default: s }
    }
}

nonisolated struct PublicTicketSeat: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let row: String
    let seat: String
    let x: Double
    let y: Double
    let accessible: Bool
    let tierId: String?
    let taken: Bool
}

nonisolated struct PublicTicketSection: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let kind: String
    let color: String
    let points: [[Double]]
    let tierId: String?
    let available: Int
    let seats: [PublicTicketSeat]
    var isGA: Bool { kind == "ga" }
}

/// The public sale page. Tier prices are buyer totals.
nonisolated struct PublicTicketEvent: Codable, Sendable, Hashable {
    let code: String
    let title: String
    let description: String?
    let orgName: String
    let venueName: String
    let venueAddress: String?
    let startsAt: Date
    let doorsAt: Date?
    let status: String
    let maxPerOrder: Int
    let onSale: Bool
    let imageUrl: String?
    let imageWidth: Int?
    let imageHeight: Int?
    let tiers: [TicketTier]
    let sections: [PublicTicketSection]
    var admissionLeft: Int? = nil
}

/// A buyer's order; amounts are what the buyer pays.
nonisolated struct TicketOrder: Codable, Sendable, Hashable, Identifiable {
    nonisolated struct Item: Codable, Sendable, Hashable, Identifiable {
        let id: String
        /// admission or parking.
        var kind: String = "admission"
        let label: String
        let sectionName: String
        var row: String? = nil
        var seat: String? = nil
        let tierName: String
        let priceCents: Int
        /// What the ticket's QR code holds, once paid.
        var qr: String? = nil
        var appleWalletUrl: String? = nil
        var googleWalletUrl: String? = nil
        var checkedInAt: Date? = nil
    }
    let id: String
    let code: String
    let status: String
    let eventTitle: String
    let orgName: String
    let venueName: String
    let venueAddress: String?
    let startsAt: Date
    let buyerName: String
    let buyerEmail: String
    let totalCents: Int
    let holdUntil: Date
    let items: [Item]
    var pdfUrl: String? = nil
}

nonisolated struct PlacedOrder: Codable, Sendable, Hashable {
    let orderId: String
    let token: String
    let url: String
    let status: String
}

nonisolated struct TicketableMatch: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let title: String
    let detail: String
    let startsAt: Date
}

/// A seat or section as the ticket chart draws it, whether for staff pricing or for buyers.
nonisolated struct ChartSeatModel: Sendable, Hashable, Identifiable {
    let id: String
    let row: String
    let seat: String
    let x: Double
    let y: Double
    let accessible: Bool
    let tierId: String?
    let taken: Bool
}

nonisolated struct ChartSectionModel: Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let kind: String
    let color: String
    let points: [[Double]]
    let tierId: String?
    let seats: [ChartSeatModel]
}

extension PublicTicketEvent {
    var chartSections: [ChartSectionModel] {
        sections.map { s in
            ChartSectionModel(id: s.id, name: s.name, kind: s.kind, color: s.color, points: s.points, tierId: s.tierId,
                              seats: s.seats.map { ChartSeatModel(id: $0.id, row: $0.row, seat: $0.seat, x: $0.x, y: $0.y, accessible: $0.accessible, tierId: $0.tierId, taken: $0.taken) })
        }
    }
}

/// Status names for ticketed events and orders.
nonisolated func ticketStatusLabel(_ s: String) -> String {
    switch s {
    case "draft": tr("Draft")
    case "on_sale": tr("On sale")
    case "closed": tr("Sales closed")
    case "cancelled": tr("Cancelled")
    case "paid": tr("Paid")
    case "pending": tr("Paying now")
    case "refunded": tr("Refunded")
    case "expired": tr("Expired")
    default: s
    }
}

// MARK: - Scanning

nonisolated struct ScanEvent: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let orgName: String
    let title: String
    let startsAt: Date
    let venueName: String
    let status: String
    let sold: Int
    let checkedIn: Int
    var parkingSold: Int? = nil
    var parkingIn: Int? = nil
}

/// What the gate shows after a scan. message says why, in the scanner's language.
nonisolated struct ScanResult: Codable, Sendable, Hashable {
    nonisolated struct Ticket: Codable, Sendable, Hashable { let id: String; let short: String; let label: String; let tierName: String; let holder: String; let accessible: Bool; var kind: String = "admission" }
    /// admitted, already_used, wrong_event, void, event_cancelled or not_found.
    let result: String
    let ok: Bool
    let message: String
    let ticket: Ticket?
    let checkedInAt: Date?
    let checkedInBy: String?
    let gate: String?
    /// entry or parking: sold and checkedIn count that kind.
    var mode: String = "entry"
    let sold: Int
    let checkedIn: Int
}

nonisolated struct ScanLogEntry: Codable, Sendable, Hashable, Identifiable {
    let id: String
    var kind: String? = nil
    let result: String
    let label: String?
    let holder: String?
    let gate: String?
    let by: String?
    let at: Date
}

nonisolated struct ScanLog: Codable, Sendable, Hashable {
    let sold: Int
    let checkedIn: Int
    let scans: [ScanLogEntry]
}

nonisolated func scanOutcomeLabel(_ r: String) -> String {
    switch r {
    case "admitted": tr("Admitted")
    case "already_used": tr("Already used")
    case "wrong_event": tr("Wrong event")
    case "wrong_kind": tr("Wrong entrance")
    case "void": tr("Not valid")
    case "event_cancelled": tr("Event cancelled")
    case "not_found": tr("Not a ticket")
    case "undone": tr("Undone")
    default: r
    }
}
