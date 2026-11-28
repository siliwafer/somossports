import Foundation

/// A venue an organization runs, with its seating chart. Chart positions are fractions (0...1) of the image.
nonisolated struct VenueSummary: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let orgId: String
    let name: String
    let address: String?
    let capacity: Int
    let sectionCount: Int
    let hasChart: Bool
}

nonisolated struct VenueSeat: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let row: String
    let seat: String
    let x: Double
    let y: Double
    let accessible: Bool
}

nonisolated struct VenueSection: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    /// "reserved" or "ga" (general admission).
    let kind: String
    let color: String
    let points: [[Double]]
    let capacity: Int
    let seats: [VenueSeat]
    var isGA: Bool { kind == "ga" }
}

nonisolated struct VenueDetail: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let orgId: String
    let orgName: String
    let name: String
    let address: String?
    let capacity: Int
    let sectionCount: Int
    let hasChart: Bool
    let imageUrl: String?
    let imageWidth: Int?
    let imageHeight: Int?
    let sections: [VenueSection]
    let canManage: Bool
}
