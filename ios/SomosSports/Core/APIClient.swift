import Foundation

nonisolated struct APIError: LocalizedError, Sendable {
    let status: Int
    let code: String
    let message: String
    var errorDescription: String? { message }
}

private nonisolated struct ErrorEnvelope: Decodable {
    struct Body: Decodable { let code: String; let message: String }
    let error: Body
}

/// JSON client for the Somos Sports REST API (see docs/API.md). Bearer-token auth.
nonisolated final class APIClient: Sendable {
    let baseURL: URL
    private let token: String?

    init(baseURL: URL, token: String?) {
        self.baseURL = baseURL
        self.token = token
    }

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let s = try decoder.singleValueContainer().decode(String.self)
            if let date = ISO8601.withFraction.date(from: s) ?? ISO8601.plain.date(from: s) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Bad date \(s)"))
        }
        return d
    }()

    static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .custom { date, encoder in
            var c = encoder.singleValueContainer()
            try c.encode(ISO8601.withFraction.string(from: date))
        }
        return e
    }()

    private func request(_ method: String, _ path: String, body: (any Encodable)? = nil) async throws -> Data {
        // `path` may carry a query string, so join as text rather than with appending(path:).
        let base = baseURL.absoluteString.hasSuffix("/") ? String(baseURL.absoluteString.dropLast()) : baseURL.absoluteString
        guard let url = URL(string: "\(base)/api/v1\(path)") else {
            throw APIError(status: 0, code: "bad_url", message: tr("Invalid server address"))
        }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("ios", forHTTPHeaderField: "x-client")
        req.setValue("application/json", forHTTPHeaderField: "accept")
        req.setValue(L10n.acceptLanguage, forHTTPHeaderField: "accept-language")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "content-type")
            req.httpBody = try Self.encoder.encode(body)
        }
        let (data, response) = try await URLSession.shared.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            if let env = try? Self.decoder.decode(ErrorEnvelope.self, from: data) {
                throw APIError(status: status, code: env.error.code, message: env.error.message)
            }
            throw APIError(status: status, code: "http_\(status)", message: tr("Server error ({0})", status))
        }
        return data
    }

    /// Raw bytes, e.g. a PDF.
    func data(_ path: String) async throws -> Data { try await request("GET", path) }

    func get<T: Decodable>(_ path: String, as: T.Type = T.self) async throws -> T {
        try Self.decoder.decode(T.self, from: try await request("GET", path))
    }

    func send<T: Decodable>(_ method: String, _ path: String, body: (any Encodable)? = nil, as: T.Type = T.self) async throws -> T {
        try Self.decoder.decode(T.self, from: try await request(method, path, body: body ?? [String: String]()))
    }

    func send(_ method: String, _ path: String, body: (any Encodable)? = nil) async throws {
        _ = try await request(method, path, body: body ?? (method == "DELETE" ? nil : [String: String]()))
    }
}

nonisolated enum ISO8601 {
    nonisolated(unsafe) static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    nonisolated(unsafe) static let plain: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()
}

/// Encodable dictionary with mixed JSON values, for request bodies.
nonisolated enum JSONValue: Encodable, Sendable {
    case string(String), int(Int), double(Double), bool(Bool), null, array([JSONValue]), object([String: JSONValue]), date(Date)

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let s): try c.encode(s)
        case .int(let i): try c.encode(i)
        case .double(let d): try c.encode(d)
        case .bool(let b): try c.encode(b)
        case .null: try c.encodeNil()
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        case .date(let d): try c.encode(ISO8601.withFraction.string(from: d))
        }
    }

    static func opt(_ s: String?) -> JSONValue { s.map { $0.isEmpty ? .null : .string($0) } ?? .null }
}

typealias JSONBody = [String: JSONValue]

extension Error {
    /// What to show for this error, or nil when there's nothing to tell: the request was cancelled
    /// because the screen reloaded or closed (URLSession says "cancelled", which isn't a problem).
    var userMessage: String? {
        if self is CancellationError { return nil }
        if let u = self as? URLError, u.code == .cancelled { return nil }
        return localizedDescription
    }
}
