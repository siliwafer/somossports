import SwiftUI

/// Settings, pushed from the Me tab: notification choices, account, legal, sign out.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var showDelete = false
    @State private var home = ""
    @State private var homeMsg: String?

    var body: some View {
        Form {
            if model.user != nil {
                Section {
                    Toggle("Schedule changes", isOn: binding(\.notifyChanges, key: "notifyChanges"))
                    Toggle("Chat messages", isOn: binding(\.notifyChat, key: "notifyChat"))
                    Toggle("RSVP reminders", isOn: binding(\.notifyReminders, key: "notifyReminders"))
                } header: {
                    Text("Notify me about")
                } footer: {
                    Text("Cancellations and weather alerts are always sent.")
                }
                Section {
                    TextField("Home address (optional)", text: $home).textContentType(.fullStreetAddress)
                    Button("Save address") { saveHome() }
                    if let homeMsg { Text(homeMsg).font(.barlow(.caption)).foregroundStyle(.secondary) }
                } header: {
                    Text("Drive times")
                } footer: {
                    Text("\"When to leave\" uses your phone's location when you allow it. If you don't, it starts from this address, which is looked up once on a map service and isn't shown to anyone.")
                }
                Section("Account") {
                    NavigationLink("Change password") { ChangePasswordView().paper() }
                    Button("Download my data") { openURL(model.webURL("settings")) }
                    Button("Delete account…", role: .destructive) { showDelete = true }
                }
                Section {
                    Button("Privacy policy") { openURL(model.webURL("privacy")) }
                    Button("Terms of service") { openURL(model.webURL("terms")) }
                }
            }
            Section {
                LabeledContent("Server", value: model.serverURL.host() ?? model.serverURL.absoluteString)
                Button("Sign out", role: .destructive) { Task { await model.signOut() } }
            }
        }
        .paper()
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showDelete) { DeleteAccountView() }
        .onAppear { home = model.roles?.homeAddress ?? "" }
    }

    private func saveHome() {
        Task {
            do {
                try await model.api.send("PUT", "/me/home", body: ["address": home])
                homeMsg = home.isEmpty ? "Removed." : "Saved."
                await model.refreshRoles()
            } catch { homeMsg = error.localizedDescription }
        }
    }

    private func binding(_ path: KeyPath<Preferences, Bool>, key: String) -> Binding<Bool> {
        Binding(
            get: { model.user?.preferences[keyPath: path] ?? true },
            set: { value in Task { try? await model.updatePreferences([key: .bool(value)]) } }
        )
    }
}

struct NotificationsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var items: [AppNotification] = []

    var body: some View {
        NavigationStack {
            List(items) { n in
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: symbol(n.kind)).foregroundStyle(n.read ? Color.secondary : Color.accentColor).frame(width: 24)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(n.title).font(.barlow(.subheadline, n.read ? .regular : .semibold))
                        Text(n.body).font(.barlow(.caption)).foregroundStyle(.secondary)
                        Text(n.createdAt, format: .relative(presentation: .named)).font(.barlow(.caption2)).foregroundStyle(.tertiary)
                    }
                }
            }
            .overlay { if items.isEmpty { ContentUnavailableView("You're all caught up", systemImage: "bell.slash") } }
            .navigationTitle("Notifications")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                ToolbarItem(placement: .topBarLeading) {
                    Button("Mark all read") {
                        Task {
                            try? await model.api.send("POST", "/notifications/read")
                            await load()
                        }
                    }
                }
            }
            .task { await load() }
        }
    }

    private func load() async {
        if let res: NotificationsResponse = try? await model.api.get("/notifications") {
            items = res.items
            model.unreadNotifications = res.unread
        }
    }

    private func symbol(_ kind: String) -> String {
        switch kind {
        case "event_cancelled": "xmark.octagon"
        case "weather": "cloud.bolt.rain"
        case "event_changed": "pencil.circle"
        case "ride": "car"
        case "rsvp_reminder": "alarm"
        default: "calendar.badge.plus"
        }
    }
}

struct ChangePasswordView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var current = ""
    @State private var new = ""
    @State private var confirm = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        Form {
            Section {
                SecureField("Current password", text: $current).textContentType(.password)
                SecureField("New password (8+ characters)", text: $new).textContentType(.newPassword)
                SecureField("Confirm new password", text: $confirm).textContentType(.newPassword)
            } footer: {
                Text("Your other devices will be signed out.")
            }
            ErrorBanner(message: error)
            Button("Change password") {
                Task {
                    busy = true
                    defer { busy = false }
                    do {
                        try await model.changePassword(current: current, new: new)
                        dismiss()
                    } catch { self.error = error.localizedDescription }
                }
            }
            .disabled(busy || current.isEmpty || new.count < 8 || new != confirm)
        }
        .navigationTitle("Change password")
    }
}

struct DeleteAccountView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var password = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("This can't be undone. Your account is deleted straight away.")
                    if model.user?.isGuardian == true {
                        Text("If you're the last guardian in your household, your children's profiles and logins are deleted too.")
                    }
                    Text("Messages you posted in team chats stay, without your name.")
                }
                .font(.barlow(.subheadline))
                Section("Enter your password to confirm") {
                    SecureField("Password", text: $password).textContentType(.password)
                }
                ErrorBanner(message: error)
                Button("Delete my account", role: .destructive) {
                    Task {
                        busy = true
                        defer { busy = false }
                        do {
                            try await model.deleteAccount(password: password)
                            dismiss()
                        } catch { self.error = error.localizedDescription }
                    }
                }
                .disabled(busy || password.isEmpty)
            }
            .navigationTitle("Delete account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }
}
