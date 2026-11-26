import SwiftUI

// Building blocks for the "Midnight Sport" look, shared by the tab screens.

/// A blue kicker ("WED · NOV 25") over a big italic title ("TODAY"), with square buttons to the right.
struct PageHeader<Trailing: View>: View {
    let title: String
    var kicker: String?
    @ViewBuilder var trailing: () -> Trailing

    init(_ title: String, kicker: String? = nil, @ViewBuilder trailing: @escaping () -> Trailing = { EmptyView() }) {
        self.title = title; self.kicker = kicker; self.trailing = trailing
    }

    var body: some View {
        HStack(alignment: .bottom, spacing: 12) {
            VStack(alignment: .leading, spacing: 0) {
                if let kicker, !kicker.isEmpty { Kicker(kicker, color: Theme.accentText, size: 15) }
                Text(title.uppercased())
                    .font(Theme.heavy(46))
                    .tracking(-0.5)
                    .foregroundStyle(Theme.rule)
                    .lineLimit(1).minimumScaleFactor(0.6)
                    .accessibilityAddTraits(.isHeader)
            }
            Spacer(minLength: 0)
            HStack(spacing: 10) { trailing() }.padding(.bottom, 6)
        }
    }
}

/// The square 44pt button in a page header: card-coloured, or solid blue for the main action.
struct HeaderButtonLabel: View {
    let symbol: String
    var badge = 0
    var filled = false
    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: 18, weight: .medium))
            .foregroundStyle(filled ? Color.white : Theme.rule)
            .frame(width: 44, height: 44)
            .background(filled ? Theme.accent : Theme.card, in: .rect(cornerRadius: 12))
            .overlay { if !filled { RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.line) } }
            .overlay(alignment: .topTrailing) { if badge > 0 { CountBadge(n: badge).offset(x: 8, y: -8) } }
    }
}

struct HeaderButton: View {
    let symbol: String
    let label: String
    var badge = 0
    var filled = false
    let action: () -> Void
    var body: some View {
        Button(action: action) { HeaderButtonLabel(symbol: symbol, badge: badge, filled: filled) }
            .buttonStyle(.plain)
            .accessibilityLabel(label)
            .accessibilityValue(badge > 0 ? "\(badge)" : "")
    }
}

/// A round blue count: unread messages, what needs you.
struct CountBadge: View {
    let n: Int
    var ring: Color? = nil
    var body: some View {
        Text("\(n)")
            .font(Theme.display(13, relativeTo: .caption))
            .monospacedDigit()
            .foregroundStyle(.white)
            .padding(.horizontal, 6)
            .frame(minWidth: 22, minHeight: 22)
            .background(Theme.accent, in: .capsule)
            .overlay { if let ring { Capsule().strokeBorder(ring, lineWidth: 2).padding(-2) } }
            .fixedSize()
    }
}

/// A slanted box, like a kit stripe.
nonisolated struct Parallelogram: Shape {
    var slant: CGFloat = 4
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.minX + slant, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX - slant, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

/// "NEXT UP", "SOFIA · PRACTICE", a kid on a team: condensed caps on a slanted tint of the colour.
struct SlantTag: View {
    let text: String
    var color: Color = Theme.accent
    var solid = false
    /// No box: a quiet label beside other tags ("FAMILY").
    var plain = false
    init(_ text: String, color: Color = Theme.accent, solid: Bool = false, plain: Bool = false) {
        self.text = text; self.color = color; self.solid = solid; self.plain = plain
    }
    var body: some View {
        Text(text.uppercased())
            .font(Theme.display(13, relativeTo: .caption))
            .tracking(1.3)
            .lineLimit(1)
            .foregroundStyle(solid ? Color.white : plain ? Theme.muted : color)
            .padding(.horizontal, plain ? 2 : 9).padding(.top, 3).padding(.bottom, 2)
            .background { if !plain { Parallelogram().fill(solid ? Theme.accent : color.opacity(0.2)) } }
            .fixedSize()
    }
}

/// A kid's colour as a small slanted swatch.
struct Swatch: View {
    let color: Color
    var body: some View { Parallelogram(slant: 2).fill(color).frame(width: 10, height: 7) }
}

/// Diagonal kit stripes fading in from the right of a feature card.
struct KitStripes: View {
    var body: some View {
        Canvas { ctx, size in
            let band: CGFloat = 16, gap: CGFloat = 18
            let rise = size.height * 0.45
            var x = size.width * 0.45 - rise
            var p = Path()
            while x < size.width {
                p.move(to: CGPoint(x: x, y: size.height))
                p.addLine(to: CGPoint(x: x + rise, y: 0))
                p.addLine(to: CGPoint(x: x + rise + band, y: 0))
                p.addLine(to: CGPoint(x: x + band, y: size.height))
                p.closeSubpath()
                x += band + gap
            }
            ctx.fill(p, with: .color(Theme.stripe))
        }
        .mask(LinearGradient(stops: [.init(color: .clear, location: 0.42), .init(color: .black, location: 0.75)], startPoint: .leading, endPoint: .trailing))
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// "5:30" over "PM" on a dark tile, scoreboard-style.
struct TimeTile: View {
    let date: Date
    var width: CGFloat = 74
    var height: CGFloat = 64
    var size: CGFloat = 31
    var body: some View {
        let parts = clockParts(date)
        VStack(spacing: 1) {
            Text(parts.clock).font(Theme.heavy(size, relativeTo: .title)).tracking(-0.3).lineLimit(1).minimumScaleFactor(0.6)
            if !parts.period.isEmpty {
                Text(parts.period.uppercased()).font(Theme.display(11, relativeTo: .caption2)).tracking(1.3).opacity(0.85)
            }
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 4)
        .frame(width: width, height: height)
        .background(Theme.tile, in: .rect(cornerRadius: 12))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(date.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))
    }
}

/// The time apart from its AM/PM, in the app's language.
func clockParts(_ date: Date) -> (clock: String, period: String) {
    let f = DateFormatter()
    f.locale = L10n.locale
    f.setLocalizedDateFormatFromTemplate("j:mm")
    let full = f.string(from: date)
    for sym in [f.amSymbol, f.pmSymbol].compactMap({ $0 }) where !sym.isEmpty && full.contains(sym) {
        return (full.replacingOccurrences(of: sym, with: "").trimmingCharacters(in: .whitespaces), sym)
    }
    return (full, "")
}

/// "LATER TODAY", "YOUR TEAMS 3": tracked caps with the count in blue.
struct SectionLabel: View {
    let text: String
    var count: Int?
    init(_ text: String, count: Int? = nil) { self.text = text; self.count = count }
    var body: some View {
        HStack(spacing: 8) {
            Kicker(text, color: Theme.label, size: 15)
            if let count, count > 0 { Text("\(count)").font(Theme.display(15)).foregroundStyle(Theme.accentText) }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// Rows in one rounded card, split by hairlines.
struct CardStack<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        VStack(spacing: 0) {
            Group(subviews: content) { rows in
                ForEach(rows) { row in
                    if row.id != rows.first?.id { Rectangle().fill(Theme.line).frame(height: 1) }
                    row
                }
            }
        }
        .card()
    }
}

extension View {
    /// The card surface: rounded, filled, with a hairline edge.
    func card(radius: CGFloat = 16) -> some View {
        background(Theme.card, in: .rect(cornerRadius: radius))
            .clipShape(.rect(cornerRadius: radius))
            .overlay(RoundedRectangle(cornerRadius: radius).strokeBorder(Theme.line))
    }
}

/// A tappable row that lights up while pressed.
struct RowButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .background(configuration.isPressed ? Theme.raised.opacity(0.7) : Color.clear)
    }
}

/// Condensed caps on a rounded block: solid blue, quiet grey, or a blue outline.
struct BlockButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary, outline }
    var kind: Kind = .primary
    var fill = true
    func makeBody(configuration: Configuration) -> some View {
        BlockLabel(kind: kind, fill: fill) { configuration.label }
            .opacity(configuration.isPressed ? 0.8 : 1)
    }
}

/// The look of a block button, for labels that aren't buttons (a Menu's label).
struct BlockLabel<Label: View>: View {
    var kind: BlockButtonStyle.Kind = .primary
    var fill = true
    var color: Color? = nil
    @ViewBuilder var label: Label
    var body: some View {
        label
            .font(Theme.display(kind == .outline ? 16 : 18, relativeTo: .headline))
            .tracking(1.1)
            .textCase(.uppercase)
            .lineLimit(1).minimumScaleFactor(0.8)
            .foregroundStyle(color ?? (kind == .primary ? Color.white : kind == .outline ? Theme.accentText : Theme.rule))
            .padding(.horizontal, kind == .outline ? 12 : 14)
            .padding(.vertical, kind == .outline ? 9 : 14)
            .frame(maxWidth: fill ? .infinity : nil)
            .background(kind == .primary ? Theme.accent : kind == .secondary ? Theme.raised : Color.clear, in: .rect(cornerRadius: kind == .outline ? 10 : 12))
            .overlay { if kind == .outline { RoundedRectangle(cornerRadius: 10).strokeBorder(color ?? Theme.accent, lineWidth: 1.5) } }
            .contentShape(Rectangle())
    }
}

/// A row in a menu card: icon, title, detail or count, chevron.
struct MenuRow: View {
    let symbol: String
    let title: String
    var detail: String?
    var badge = 0
    var tint: Color = Theme.muted
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: symbol).font(.system(size: 18)).foregroundStyle(tint).frame(width: 24)
            Text(title).font(.barlow(.body, .medium)).foregroundStyle(Theme.rule)
            Spacer(minLength: 8)
            if let detail { Text(detail).font(.barlow(.subheadline)).foregroundStyle(Theme.muted).lineLimit(1) }
            if badge > 0 { CountBadge(n: badge) }
            Chevron()
        }
        .padding(.horizontal, 16).padding(.vertical, 15)
        .contentShape(Rectangle())
    }
}

struct Chevron: View {
    var body: some View {
        Image(systemName: "chevron.right").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.muted.opacity(0.8)).accessibilityHidden(true)
    }
}

/// A square icon tile inside a card row.
struct IconTile: View {
    let symbol: String
    var tint: Color = Theme.accentText
    var size: CGFloat = 44
    var body: some View {
        Image(systemName: symbol).font(.system(size: size * 0.42))
            .foregroundStyle(tint)
            .frame(width: size, height: size)
            .background(Theme.raised, in: .rect(cornerRadius: 12))
            .accessibilityHidden(true)
    }
}

/// Two-way switch: TEAM ROOMS / PRIVATE.
struct Segments<Tag: Hashable>: View {
    @Binding var selection: Tag
    let options: [(tag: Tag, label: String, badge: Int)]
    var body: some View {
        HStack(spacing: 4) {
            ForEach(options, id: \.tag) { o in
                let on = selection == o.tag
                Button { selection = o.tag } label: {
                    HStack(spacing: 6) {
                        Text(o.label.uppercased()).font(Theme.display(17)).tracking(1.4)
                        if o.badge > 0 && !on { CountBadge(n: o.badge) }
                    }
                    .foregroundStyle(on ? Theme.onInverse : Theme.muted)
                    .frame(maxWidth: .infinity).padding(.vertical, 11)
                    .background(on ? Theme.inverse : Color.clear, in: .rect(cornerRadius: 10))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(4)
        .background(Theme.card, in: .rect(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.line))
    }
}
