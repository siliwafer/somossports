import UIKit

/// App icons a person can pick (same list as the web's lib/appicons.ts). The choice is saved to
/// the account, so it follows them to every device and becomes the web favicon too.
enum AppIcons {
    static let all: [(id: String, label: String)] = [
        ("classic", "Classic"), ("night", "Night"), ("soccer", "Soccer"), ("basketball", "Basketball"),
        ("baseball", "Baseball"), ("softball", "Softball"), ("football", "Football"), ("volleyball", "Volleyball"),
        ("hockey", "Hockey"), ("tennis", "Tennis"), ("golf", "Golf"), ("swim", "Swimming")
    ]

    /// Switch the home-screen icon to the account's choice. iOS shows its own short notice when it changes.
    static func apply(_ id: String?) {
        let id = id ?? "classic"
        guard all.contains(where: { $0.id == id }), UIApplication.shared.supportsAlternateIcons else { return }
        let name: String? = id == "classic" ? nil : "AppIcon-\(id)"
        guard UIApplication.shared.alternateIconName != name else { return }
        UIApplication.shared.setAlternateIconName(name) { error in
            if let error { print("[icon]", error.localizedDescription) }
        }
    }
}
