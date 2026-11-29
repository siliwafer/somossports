import Foundation

/// A form's document: plain text with fields placed right in the sentences, so a signed copy
/// reads "I, Ana Rivera, parent of Mia Rivera…" instead of "I, ____________, parent of ____________".
///
/// Stored body: paragraphs separated by a blank line, "# " for a heading, "- " for a bullet, and
/// {{id}} where a field's answer goes. The id is one of the form's fields or an automatic one (the
/// player's name, the signer, the date…), filled in for each family. Fields that don't appear in
/// the text are asked as questions after it.
///
/// In the editor the same text reads [[Field label]]; toEditor / fromEditor convert between the two.
/// Same rules as the web (web/src/lib/formdoc.ts) and Android (FormDoc.kt).
nonisolated enum FormDoc {
    struct AutoField: Sendable, Hashable { let id: String; let label: String }

    static let autoFields: [AutoField] = [
        AutoField(id: "player", label: "Player name"),
        AutoField(id: "birthdate", label: "Player birthdate"),
        AutoField(id: "team", label: "Team"),
        AutoField(id: "signer", label: "Signer name"),
        AutoField(id: "date", label: "Date signed"),
    ]

    static func isAuto(_ id: String) -> Bool { autoFields.contains { $0.id == id } }

    enum Part: Sendable, Hashable { case text(String), field(String) }

    struct Block: Sendable, Hashable {
        enum Kind: Sendable, Hashable { case h, p, li }
        let kind: Kind
        let parts: [Part]
    }

    /// {{id}} with an id of 1–40 letters, digits, _ or -.
    private static func tokens(in s: String) -> [(range: Range<String.Index>, id: String)] {
        s.matches(of: /\{\{([A-Za-z0-9_\-]{1,40})\}\}/).map { ($0.range, String($0.output.1)) }
    }

    private static func parts(_ line: String, known: (String) -> Bool) -> [Part] {
        var out: [Part] = []
        var last = line.startIndex
        for m in tokens(in: line) where known(m.id) {
            if m.range.lowerBound > last { out.append(.text(String(line[last..<m.range.lowerBound]))) }
            out.append(.field(m.id))
            last = m.range.upperBound
        }
        if last < line.endIndex { out.append(.text(String(line[last...]))) }
        return out
    }

    /// The body as headings, paragraphs and bullets. Unknown {{tokens}} stay as text.
    static func parse(_ body: String?, fieldIds: [String]) -> [Block] {
        guard let body, !body.isEmpty else { return [] }
        let ids = Set(fieldIds)
        let known: (String) -> Bool = { ids.contains($0) || isAuto($0) }
        var blocks: [Block] = []
        var para: [String] = []
        func flush() {
            if !para.isEmpty { blocks.append(Block(kind: .p, parts: parts(para.joined(separator: " "), known: known))) }
            para = []
        }
        let normalized = body.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        for raw in normalized.split(separator: "\n", omittingEmptySubsequences: false) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.isEmpty { flush() }
            else if line.hasPrefix("# ") {
                flush()
                blocks.append(Block(kind: .h, parts: parts(String(line.dropFirst(2)).trimmingCharacters(in: .whitespaces), known: known)))
            } else if line.count >= 2, ["-", "•", "*"].contains(line.first!), line.dropFirst().first == " " {
                flush()
                blocks.append(Block(kind: .li, parts: parts(String(line.dropFirst(2)).trimmingCharacters(in: .whitespaces), known: known)))
            } else { para.append(line) }
        }
        flush()
        return blocks
    }

    static func parse(_ body: String?, fields: [FormField]) -> [Block] { parse(body, fieldIds: fields.map(\.id)) }

    /// Field ids placed in the text, in order.
    static func placedIds(_ body: String?, fields: [FormField]) -> [String] {
        var seen: [String] = []
        for b in parse(body, fields: fields) {
            for p in b.parts { if case .field(let id) = p, !seen.contains(id) { seen.append(id) } }
        }
        return seen
    }

    /// Fields asked after the text: the ones it doesn't place.
    static func questions(_ body: String?, fields: [FormField]) -> [FormField] {
        let placed = Set(placedIds(body, fields: fields))
        return fields.filter { !placed.contains($0.id) }
    }

    /// How an answer reads in the text.
    static func answerText(_ field: FormField?, _ value: String?) -> String {
        guard let value, !value.isEmpty else { return "" }
        if field?.type == "yesno" { return value == "yes" ? tr("Yes") : value == "no" ? tr("No") : value }
        if field?.type == "checkbox" { return value == "yes" ? tr("Agreed") : tr("Not agreed") }
        return value
    }

    /// Stored body → editor text, with automatic fields' labels in the app's language.
    static func toEditor(_ body: String?, fields: [FormField]) -> String {
        guard let body, !body.isEmpty else { return "" }
        var out = ""
        var last = body.startIndex
        for m in tokens(in: body) {
            out += body[last..<m.range.lowerBound]
            if let auto = autoFields.first(where: { $0.id == m.id }) { out += "[[\(tr(auto.label))]]" }
            else if let f = fields.first(where: { $0.id == m.id }) { out += "[[\(f.label)]]" }
            else { out += body[m.range] }
            last = m.range.upperBound
        }
        out += body[last...]
        return out
    }

    static func norm(_ s: String) -> String {
        s.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    /// Editor text → stored body, matching [[labels]] to fields (or automatic ones). A [[label]]
    /// that matches nothing adds a required text field with that label.
    static func fromEditor(_ text: String, fields: [FormField]) -> (body: String, fields: [FormField]) {
        var out = fields
        func nextId() -> String {
            var n = out.count + 1
            while out.contains(where: { $0.id == "q\(n)" }) { n += 1 }
            return "q\(n)"
        }
        var body = ""
        var last = text.startIndex
        for m in text.matches(of: /\[\[([^\[\]\n]{1,120})\]\]/) {
            body += text[last..<m.range.lowerBound]
            last = m.range.upperBound
            let raw = String(m.output.1)
            let want = norm(raw)
            if let auto = autoFields.first(where: { norm($0.label) == want || norm(tr($0.label)) == want }) {
                body += "{{\(auto.id)}}"
                continue
            }
            if let f = out.first(where: { norm($0.label) == want }) {
                body += "{{\(f.id)}}"
            } else {
                let f = FormField(id: nextId(), label: raw.trimmingCharacters(in: .whitespacesAndNewlines), type: "text", required: true)
                out.append(f)
                body += "{{\(f.id)}}"
            }
        }
        body += text[last...]
        return (body, out)
    }

    // MARK: Days (YYYY-MM-DD, as the web stores dates)

    static func day(_ s: String) -> Date? {
        let p = s.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: p[0], month: p[1], day: p[2], hour: 12))
    }

    static func dayString(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// "March 4, 2015" in the app's language.
    static func longDay(_ d: Date) -> String { d.formatted(Date.FormatStyle(date: .long, time: .omitted).locale(L10n.locale)) }
    static func longDay(_ s: String) -> String { day(s).map { longDay($0) } ?? s }
}
