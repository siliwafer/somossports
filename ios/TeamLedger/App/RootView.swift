import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if model.isSignedIn {
            MainTabs()
        } else {
            LoginView()
        }
    }
}

struct MainTabs: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        TabView(selection: $model.selectedTab) {
            Tab("Schedule", systemImage: "calendar", value: AppTab.schedule) {
                ScheduleView()
            }
            if model.user?.canMessage == true {
                Tab("Chat", systemImage: "bubble.left.and.bubble.right", value: AppTab.chat) {
                    ChatListView()
                }
                .badge(model.unreadChat)
            }
            Tab("Teams", systemImage: "person.3", value: AppTab.teams) {
                TeamsView()
            }
            if model.user?.householdId != nil {
                Tab("Family", systemImage: "house", value: AppTab.family) {
                    FamilyView()
                }
            }
            Tab("Settings", systemImage: "gearshape", value: AppTab.settings) {
                SettingsView()
            }
            .badge(model.unreadNotifications)
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        // Paper behind every list and form in the app.
        .scrollContentBackground(.hidden)
        .background(Theme.paper.ignoresSafeArea())
    }
}

/// Small shared views.
struct KidDot: View {
    let hex: String
    var size: CGFloat = 10
    var body: some View {
        Circle().fill(Color(hex: hex)).frame(width: size, height: size)
    }
}

struct ErrorBanner: View {
    let message: String?
    var body: some View {
        if let message {
            Label(message, systemImage: "exclamationmark.triangle.fill")
                .font(.callout)
                .foregroundStyle(.red)
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(.red.opacity(0.1), in: .rect(cornerRadius: 10))
        }
    }
}

extension EventType {
    var symbol: String {
        switch self {
        case .game: "trophy"
        case .practice: "figure.run"
        case .tournament: "flag.2.crossed"
        case .event: "party.popper"
        }
    }
    var label: String { rawValue.capitalized }
}

extension RsvpStatus {
    var label: String {
        switch self {
        case .yes: "Going"
        case .maybe: "Maybe"
        case .no: "Can't go"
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
