import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Group {
            if model.isSignedIn {
                MainTabs()
            } else {
                LoginView()
            }
        }
        // A new language redraws everything, and dates follow it.
        .id(model.languageVersion)
        .environment(\.locale, L10n.locale)
    }
}

struct MainTabs: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        // The system tab bar, so iOS draws it in Liquid Glass; the screens carry the Midnight Sport look.
        TabView(selection: $model.selectedTab) {
            Tab(tr("Today"), systemImage: "sun.max", value: AppTab.today) {
                TodayView()
            }
            Tab(tr("Schedule"), systemImage: "calendar", value: AppTab.schedule) {
                ScheduleView()
            }
            if model.user?.canMessage == true {
                Tab(tr("Chat"), systemImage: "bubble.left", value: AppTab.chat) {
                    ChatListView()
                }
                .badge(model.unreadChat)
            }
            Tab(tr("Me"), systemImage: "person", value: AppTab.me) {
                MeView()
            }
            .badge(model.unreadNotifications)
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        // New accounts first say what brought them here.
        .fullScreenCover(isPresented: Binding(get: { model.roles?.onboarded == false }, set: { _ in })) { WelcomeView().tint(Theme.pitch) }
        // A page opened from a link, notification or push.
        .sheet(item: $model.presentedLink) { PresentedLinkSheet(link: $0) }
        // An invite link: join with that code.
        .sheet(item: Binding(get: { model.pendingJoinCode.map(IdentifiedString.init) }, set: { model.pendingJoinCode = $0?.value })) { c in
            JoinTeamView(code: c.value) {}
        }
        // The page colour behind every list and form in the app.
        .scrollContentBackground(.hidden)
        .background(Theme.paper.ignoresSafeArea())
    }
}

/// Small shared views.
struct KidDot: View {
    let hex: String
    var size: CGFloat = 10
    var body: some View {
        Parallelogram(slant: size * 0.2).fill(Color(hex: hex)).frame(width: size, height: size * 0.75)
    }
}

struct ErrorBanner: View {
    let message: String?
    var body: some View {
        if let message {
            Label(message, systemImage: "exclamationmark.triangle.fill")
                .font(.barlow(.callout))
                .foregroundStyle(Theme.out)
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.out.opacity(0.12), in: .rect(cornerRadius: 12))
        }
    }
}

extension EventType {
    var symbol: String {
        switch self {
        case .game: "trophy"
        case .practice: "figure.run"
        case .tournament: "flag.2.crossed"
        case .expo: "binoculars"
        case .event: "party.popper"
        }
    }
    var label: String { tr(rawValue.capitalized) }
    /// The type in the sport's own words: a swim meet, a tennis match.
    func label(for sport: String) -> String { self == .game ? Sport.of(sport).game : label }
}

extension RsvpStatus {
    var label: String {
        switch self {
        case .yes: tr("Going")
        case .maybe: tr("Maybe")
        case .no: tr("Can't go")
        }
    }
    var color: Color {
        switch self {
        case .yes: Theme.going
        case .maybe: Theme.maybe
        case .no: Theme.out
        }
    }
}
