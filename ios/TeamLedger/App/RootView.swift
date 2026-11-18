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
        TabView {
            Tab("Schedule", systemImage: "calendar") {
                ScheduleView()
            }
            if model.user?.canMessage == true {
                Tab("Chat", systemImage: "bubble.left.and.bubble.right") {
                    ChatListView()
                }
                .badge(model.unreadChat)
            }
            Tab("Teams", systemImage: "person.3") {
                TeamsView()
            }
            if model.user?.householdId != nil {
                Tab("Family", systemImage: "house") {
                    FamilyView()
                }
            }
            Tab("Settings", systemImage: "gearshape") {
                SettingsView()
            }
            .badge(model.unreadNotifications)
        }
        .tabBarMinimizeBehavior(.onScrollDown)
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
        case .yes: .green
        case .maybe: .orange
        case .no: .red
        }
    }
}
