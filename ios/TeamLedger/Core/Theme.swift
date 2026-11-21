import SwiftUI
import UIKit

/// TeamLedger's look, shared with the web app: a match-day programme.
/// Paper and ink, pitch green as the club colour, cone orange for "needs you now",
/// Barlow for text, Barlow Semi Condensed for anything you'd read from the touchline (titles, times, labels).
enum Theme {
    static let pitch = Color(light: 0x1D5B3C, dark: 0x7FC79C)
    static let cone = Color(light: 0xF0521C, dark: 0xFF7440)
    static let paper = Color(light: 0xF2EEE4, dark: 0x0F1311)
    static let card = Color(light: 0xFFFDF7, dark: 0x171C19)
    static let rule = Color(light: 0x1B201D, dark: 0xEFEADC)
    static let line = Color(light: 0xD9D2BF, dark: 0x2C352F)
    static let going = Color(light: 0x1D6B3C, dark: 0x7FC79C)
    static let maybe = Color(light: 0xA3530A, dark: 0xF5B35C)
    static let out = Color(light: 0xB42318, dark: 0xFF8A7A)
    /// Text on a solid pitch, cone or RSVP fill: paper in light mode, ink in dark mode where the fills turn pale.
    static let onFill = Color(light: 0xFFFDF7, dark: 0x0F1311)

    /// Barlow Semi Condensed Bold; `relativeTo` keeps it scaling with Dynamic Type.
    static func display(_ size: CGFloat, relativeTo style: Font.TextStyle = .body) -> Font {
        .custom("BarlowSemiCondensed-Bold", size: size, relativeTo: style)
    }

    /// Navigation titles in Barlow Semi Condensed.
    static func applyNavigationBarFonts() {
        let large = UIFont(name: "BarlowSemiCondensed-ExtraBold", size: 36) ?? .systemFont(ofSize: 34, weight: .heavy)
        let inline = UIFont(name: "BarlowSemiCondensed-Bold", size: 19) ?? .systemFont(ofSize: 17, weight: .bold)
        let nav = UINavigationBar.appearance()
        nav.largeTitleTextAttributes = [.font: UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: large)]
        nav.titleTextAttributes = [.font: UIFontMetrics(forTextStyle: .headline).scaledFont(for: inline)]
        let tab = UIFont(name: "Barlow-SemiBold", size: 11) ?? .systemFont(ofSize: 10, weight: .semibold)
        UITabBarItem.appearance().setTitleTextAttributes([.font: tab], for: .normal)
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

/// Uppercase compressed label with tracking: "GAME", "ARRIVE BY", "TODAY".
struct Kicker: View {
    let text: String
    var color: Color = .secondary
    var size: CGFloat = 14
    init(_ text: String, color: Color = .secondary, size: CGFloat = 14) {
        self.text = text; self.color = color; self.size = size
    }
    var body: some View {
        Text(text.uppercased())
            .font(Theme.display(size))
            .tracking(size * 0.08)
            .foregroundStyle(color)
    }
}

/// The pennant logo, drawn in SwiftUI so it stays crisp at any size.
struct Pennant: View {
    var size: CGFloat = 34
    var body: some View {
        Canvas { ctx, s in
            let k = s.width / 64
            ctx.fill(Path(roundedRect: CGRect(origin: .zero, size: s), cornerRadius: 12 * k), with: .color(Color(red: 0.114, green: 0.357, blue: 0.235)))
            var pole = Path(); pole.move(to: CGPoint(x: 17 * k, y: 12 * k)); pole.addLine(to: CGPoint(x: 17 * k, y: 54 * k))
            ctx.stroke(pole, with: .color(Color(red: 1, green: 0.99, blue: 0.97)), style: StrokeStyle(lineWidth: 4 * k, lineCap: .round))
            var flag = Path(); flag.move(to: CGPoint(x: 19 * k, y: 15 * k)); flag.addLine(to: CGPoint(x: 50 * k, y: 24.5 * k)); flag.addLine(to: CGPoint(x: 19 * k, y: 34 * k)); flag.closeSubpath()
            ctx.fill(flag, with: .color(Color(red: 1, green: 0.99, blue: 0.97)))
            var band = Path(); band.move(to: CGPoint(x: 19 * k, y: 15 * k)); band.addLine(to: CGPoint(x: 28 * k, y: 17.8 * k)); band.addLine(to: CGPoint(x: 28 * k, y: 31.3 * k)); band.addLine(to: CGPoint(x: 19 * k, y: 34 * k)); band.closeSubpath()
            let orange = Color(red: 0.941, green: 0.322, blue: 0.11)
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
