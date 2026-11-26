import SwiftUI
import UIKit

/// TeamLedger's look, shared with the web and Android apps: "Midnight Sport".
/// Navy-black (or white) with electric blue for whatever needs you, each kid in their own colour.
/// Barlow Condensed italic for anything shouted from the touchline (titles, times, team names),
/// Barlow Condensed caps for labels and buttons, Barlow for reading.
enum Theme {
    /// Electric blue: the main action, unread counts, what needs you.
    static let accent = Color(light: 0x2745EF, dark: 0x3E5AFD)
    /// Blue as text on the page background (kickers, counts, links): lighter in the dark.
    static let accentText = Color(light: 0x2745EF, dark: 0x8296FF)
    /// Older names for the brand colours, kept so every screen picks up the new look.
    static let pitch = Color(light: 0x2745EF, dark: 0x5B74FF)
    static let cone = Color(light: 0x2745EF, dark: 0x5B74FF)
    static let paper = Color(light: 0xFFFFFF, dark: 0x0A0D15)
    static let card = Color(light: 0xF3F5F9, dark: 0x141923)
    /// Inside a card: icon tiles and secondary buttons.
    static let raised = Color(light: 0xE7EAF2, dark: 0x1E2532)
    static let rule = Color(light: 0x0A0D15, dark: 0xFFFFFF)
    static let line = Color(light: 0xE3E7EE, dark: 0x1D2330)
    static let muted = Color(light: 0x5B6375, dark: 0x8B93A5)
    static let label = Color(light: 0x4B5466, dark: 0x8B93A5)
    /// The scoreboard: time tiles in both themes.
    static let tile = Color(light: 0x0A0D15, dark: 0x0A0D15)
    static let tabBar = Color(light: 0x0A0D15, dark: 0x131821)
    static let tabOn = Color(light: 0xE8EDF5, dark: 0x1E2532)
    static let tabOnText = Color(light: 0x2745EF, dark: 0x8296FF)
    /// The diagonal kit stripes on feature cards.
    static let stripe = Color(light: 0xE3EAF8, dark: 0x191F32)
    /// The chosen chip or segment, inverted.
    static let inverse = Color(light: 0x0A0B12, dark: 0xF4F6FA)
    static let onInverse = Color(light: 0xFFFFFF, dark: 0x0A0D15)
    static let going = Color(light: 0x15803D, dark: 0x4ADE80)
    static let maybe = Color(light: 0xB45309, dark: 0xFBBF24)
    static let out = Color(light: 0xDC2626, dark: 0xF87171)
    /// Text on a solid blue or RSVP fill.
    static let onFill = Color.white

    /// Barlow Condensed Bold: labels, buttons, kickers. `relativeTo` keeps it scaling with Dynamic Type.
    static func display(_ size: CGFloat, relativeTo style: Font.TextStyle = .body) -> Font {
        .custom("BarlowCondensed-Bold", size: size, relativeTo: style)
    }
    /// Barlow Condensed ExtraBold Italic: page titles and scoreboard times.
    static func heavy(_ size: CGFloat, relativeTo style: Font.TextStyle = .largeTitle) -> Font {
        .custom("BarlowCondensed-ExtraBoldItalic", size: size, relativeTo: style)
    }
    /// Barlow Condensed Bold Italic: team names and section titles.
    static func italic(_ size: CGFloat, relativeTo style: Font.TextStyle = .title3) -> Font {
        .custom("BarlowCondensed-BoldItalic", size: size, relativeTo: style)
    }

    /// Navigation titles on pushed screens in Barlow Condensed italic.
    static func applyNavigationBarFonts() {
        let large = UIFont(name: "BarlowCondensed-ExtraBoldItalic", size: 38) ?? .systemFont(ofSize: 34, weight: .heavy)
        let inline = UIFont(name: "BarlowCondensed-BoldItalic", size: 21) ?? .systemFont(ofSize: 17, weight: .bold)
        let nav = UINavigationBar.appearance()
        nav.largeTitleTextAttributes = [.font: UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: large)]
        nav.titleTextAttributes = [.font: UIFontMetrics(forTextStyle: .headline).scaledFont(for: inline)]
        let tab = UIFont(name: "BarlowCondensed-Bold", size: 12) ?? .systemFont(ofSize: 10, weight: .semibold)
        UITabBarItem.appearance().setTitleTextAttributes([.font: tab], for: .normal)
        let seg = UIFont(name: "BarlowCondensed-Bold", size: 15) ?? .systemFont(ofSize: 14, weight: .bold)
        UISegmentedControl.appearance().setTitleTextAttributes([.font: seg], for: .normal)
    }
}

extension Font {
    /// Barlow at the size of a system text style, scaling with Dynamic Type.
    /// Small styles run a point larger than SF because Barlow sets a little smaller.
    static func barlow(_ style: Font.TextStyle, _ weight: Font.Weight = .regular) -> Font {
        let size: CGFloat = switch style {
        case .largeTitle: 34
        case .title: 28
        case .title2: 22
        case .title3: 20
        case .headline, .body: 17
        case .callout: 16
        case .subheadline: 15.5
        case .footnote: 14
        case .caption: 13
        case .caption2: 12
        default: 17
        }
        let w = style == .headline && weight == .regular ? .semibold : weight
        let name = switch w {
        case .medium: "Barlow-Medium"
        case .semibold: "Barlow-SemiBold"
        case .bold, .heavy, .black: "Barlow-Bold"
        default: "Barlow-Regular"
        }
        return .custom(name, size: size, relativeTo: style)
    }
}

extension Color {
    init(light: UInt32, dark: UInt32) {
        // SwiftUI can resolve colours on its background render thread, so the provider
        // must not be tied to the main actor (the project's default isolation).
        let lightColor = Self.uiColor(light), darkColor = Self.uiColor(dark)
        self.init(uiColor: UIColor { @Sendable traits in traits.userInterfaceStyle == .dark ? darkColor : lightColor })
    }

    private nonisolated static func uiColor(_ v: UInt32) -> UIColor {
        UIColor(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255, alpha: 1)
    }
}

/// Uppercase condensed label with tracking: "GAME", "ARRIVE BY", "WED · NOV 25".
struct Kicker: View {
    let text: String
    var color: Color = Theme.label
    var size: CGFloat = 14
    init(_ text: String, color: Color = Theme.label, size: CGFloat = 14) {
        self.text = text; self.color = color; self.size = size
    }
    var body: some View {
        Text(text.uppercased())
            .font(Theme.display(size))
            .tracking(size * 0.12)
            .foregroundStyle(color)
    }
}

/// The pennant logo, drawn in SwiftUI so it stays crisp at any size.
struct Pennant: View {
    var size: CGFloat = 34
    var body: some View {
        Canvas { ctx, s in
            let k = s.width / 64
            ctx.fill(Path(roundedRect: CGRect(origin: .zero, size: s), cornerRadius: 12 * k), with: .color(Color(red: 0.153, green: 0.271, blue: 0.937)))
            var pole = Path(); pole.move(to: CGPoint(x: 17 * k, y: 12 * k)); pole.addLine(to: CGPoint(x: 17 * k, y: 54 * k))
            ctx.stroke(pole, with: .color(Color(red: 1, green: 0.99, blue: 0.97)), style: StrokeStyle(lineWidth: 4 * k, lineCap: .round))
            var flag = Path(); flag.move(to: CGPoint(x: 19 * k, y: 15 * k)); flag.addLine(to: CGPoint(x: 50 * k, y: 24.5 * k)); flag.addLine(to: CGPoint(x: 19 * k, y: 34 * k)); flag.closeSubpath()
            ctx.fill(flag, with: .color(Color(red: 1, green: 0.99, blue: 0.97)))
            var band = Path(); band.move(to: CGPoint(x: 19 * k, y: 15 * k)); band.addLine(to: CGPoint(x: 28 * k, y: 17.8 * k)); band.addLine(to: CGPoint(x: 28 * k, y: 31.3 * k)); band.addLine(to: CGPoint(x: 19 * k, y: 34 * k)); band.closeSubpath()
            let orange = Color(red: 0.039, green: 0.051, blue: 0.082)
            ctx.fill(band, with: .color(orange))
            ctx.fill(Path(ellipseIn: CGRect(x: 13.5 * k, y: 7.5 * k, width: 7 * k, height: 7 * k)), with: .color(orange))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

extension View {
    /// Paper behind a list or form; pushed screens need it as well as the tab roots.
    func paper() -> some View {
        scrollContentBackground(.hidden).background(Theme.paper.ignoresSafeArea())
    }
}
