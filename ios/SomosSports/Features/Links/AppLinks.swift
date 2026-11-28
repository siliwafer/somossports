import SwiftUI

/// A page of the app, from a link (in chat, a notification, or a push): /events/ID, /teams/ID,
/// /forms/ID?player=P, /payments, /chat/ID, /discover, /today, /me. Anything else opens in the browser.
enum AppLink: Hashable, Identifiable {
    case event(String), team(String), form(String, player: String?), payments, chat(String), discover, today, me, importProject(String), familyLink(String), families(String), org(String), reports

    var id: Self { self }

    /// The public site, whose links (universal links) open in the app.
    static let siteHosts: Set<String> = ["somossports.com", "www.somossports.com"]

    /// From a full URL on this app's server or the public site.
    init?(_ url: URL, server: URL) {
        guard let host = url.host(), host == server.host() || Self.siteHosts.contains(host) else { return nil }
        self.init(path: url.path() + (url.query().map { "?\($0)" } ?? ""))
    }

    /// From a path like /forms/frm_1?player=ply_2.
    init?(path: String) {
        guard let c = URLComponents(string: path) else { return nil }
        let parts = c.path.split(separator: "/").map(String.init)
        let query = { (name: String) in c.queryItems?.first { $0.name == name }?.value }
        switch (parts.first, parts.count) {
        case ("events", 2): self = .event(parts[1])
        case ("teams", 2): self = .team(parts[1])
        case ("teams", 3) where parts[2] == "families": self = .families(parts[1])
        case ("link", 2): self = .familyLink(parts[1])
        case ("forms", 2): self = .form(parts[1], player: query("player"))
        case ("chat", 2) where parts[1] == "reports": self = .reports
        case ("chat", 2): self = .chat(parts[1])
        case ("orgs", 2): self = .org(parts[1])
        case ("import", 2): self = .importProject(parts[1])
        case ("payments", _): self = .payments
        case ("discover", _): self = .discover
        case ("today", _), (nil, _): self = .today
        case ("me", _): self = .me
        default: return nil
        }
    }

    /// The screen to push for links that open on top of where you are.
    @ViewBuilder var destination: some View {
        switch self {
        case .event(let id): EventDetailView(eventId: id).paper()
        case .team(let id): TeamDetailView(teamId: id).paper()
        case .form(let id, let player): FormFillView(formId: id, playerId: player).paper()
        case .payments: PaymentsView().paper()
        case .discover: DiscoverView()
        case .importProject(let id): ImportDetailView(importId: id)
        case .familyLink(let code): FamilyLinkView(code: code).paper()
        case .families(let id): FamiliesView(teamId: id).paper()
        case .org(let id): OrgDetailView(orgId: id).paper()
        case .reports: ReportsView().paper()
        case .chat, .today, .me: EmptyView()
        }
    }

    /// Tabs and conversations are switched to rather than pushed.
    var isTab: Bool {
        switch self { case .chat, .today, .me: true; default: false }
    }
}

extension AppModel {
    /// Go to a page of the app: switch tabs for chats, Today and Me; show anything else on top.
    func open(_ link: AppLink) {
        switch link {
        case .chat(let id): selectedTab = .chat; pendingChannelId = id
        case .today: selectedTab = .today
        case .me: selectedTab = .me
        default: presentedLink = link
        }
    }

    func open(path: String) {
        if let link = AppLink(path: path) { open(link) }
    }

    /// A tapped universal link (https://somossports.com/…): an invite code opens Join, a page of the app opens
    /// that page, and anything else goes to the browser.
    func open(universalLink url: URL) -> Bool {
        guard let host = url.host(), host == serverURL.host() || AppLink.siteHosts.contains(host) else { return false }
        let parts = url.pathComponents.filter { $0 != "/" }
        if parts.count == 2, parts[0] == "join" { pendingJoinCode = parts[1].uppercased(); return true }
        guard let link = AppLink(url, server: serverURL) else { return false }
        open(link)
        return true
    }
}

/// Shows a linked page over the tabs, with a Done button.
struct PresentedLinkSheet: View {
    @Environment(\.dismiss) private var dismiss
    let link: AppLink
    var body: some View {
        NavigationStack {
            link.destination
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button(tr("Done")) { dismiss() } } }
                .navigationDestination(for: EventRoute.self) { EventDetailView(eventId: $0.id).paper() }
                .navigationDestination(for: TeamRoute.self) { TeamDetailView(teamId: $0.id).paper() }
        }
    }
}
