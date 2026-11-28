import Foundation

/// Cents from an amount someone typed: "$1,200", "1,200.50", "19,99" or "1.234,56".
/// Grouping separators are dropped and the result is rounded to the nearest cent; nil if it isn't a non-negative amount.
func moneyCents(_ typed: String) -> Int? {
    var s = typed.replacingOccurrences(of: "$", with: "").replacingOccurrences(of: " ", with: "").trimmingCharacters(in: .whitespaces)
    guard !s.isEmpty else { return nil }
    let hasComma = s.contains(","), hasDot = s.contains(".")
    if hasComma && hasDot {
        // The later of the two is the decimal point.
        if s.lastIndex(of: ",")! > s.lastIndex(of: ".")! { s = s.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: ",", with: ".") }
        else { s = s.replacingOccurrences(of: ",", with: "") }
    } else if hasComma {
        // "1,200" or "12,000,000" groups thousands; "19,99" is a decimal comma.
        s = s.range(of: #"^\d{1,3}(,\d{3})+$"#, options: .regularExpression) != nil ? s.replacingOccurrences(of: ",", with: "") : s.replacingOccurrences(of: ",", with: ".")
    }
    guard let d = Decimal(string: s, locale: Locale(identifier: "en_US_POSIX")), d >= 0 else { return nil }
    var cents = d * 100, rounded = Decimal()
    NSDecimalRound(&rounded, &cents, 0, .plain)
    return NSDecimalNumber(decimal: rounded).intValue
}
