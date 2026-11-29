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
                    Toggle(tr("Schedule changes"), isOn: binding(\.notifyChanges, key: "notifyChanges"))
                    Toggle(tr("Chat messages"), isOn: binding(\.notifyChat, key: "notifyChat"))
                    Toggle(tr("Reminders for what needs you"), isOn: binding(\.notifyReminders, key: "notifyReminders"))
                } header: {
                    Text(tr("Notify me about"))
                } footer: {
                    Text(tr("Cancellations and weather alerts are always sent."))
                }
                Section {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 68), spacing: 12)], spacing: 12) {
                        ForEach(AppIcons.all, id: \.id) { icon in
                            let on = (model.user?.appIcon ?? "classic") == icon.id
                            Button {
                                Task { try? await model.updatePreferences(["appIcon": .string(icon.id)]) }
                            } label: {
                                VStack(spacing: 4) {
                                    Image("IconPreview-\(icon.id)").resizable().frame(width: 56, height: 56)
                                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(on ? Theme.cone : .clear, lineWidth: 3).padding(-4))
                                    Text(tr(icon.label)).font(.barlow(.caption2)).foregroundStyle(.primary)
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(on ? .isSelected : [])
                        }
                    }
                    .padding(.vertical, 6)
                } header: {
                    Text(tr("App icon"))
                } footer: {
                    Text(tr("Your pick follows your account: the app on your other phones and the Somos Sports tab in your browser use it too."))
                }
                Section {
                    TextField(tr("Home address (optional)"), text: $home).textContentType(.fullStreetAddress)
                    Button(tr("Save address")) { saveHome() }
                    if let homeMsg { Text(homeMsg).font(.barlow(.caption)).foregroundStyle(.secondary) }
                } header: {
                    Text(tr("Drive times"))
                } footer: {
                    Text(tr("\"When to leave\" uses your phone's location when you allow it. If you don't, it starts from this address, which is looked up once on a map service and isn't shown to anyone."))
                }
                Section(tr("Language")) {
                    Picker(tr("Language"), selection: Binding(get: { L10n.chosen ?? "" }, set: { model.setLanguage($0.isEmpty ? nil : $0) })) {
                        Text(tr("Same as this device")).tag("")
                        ForEach(L10n.choices, id: \.id) { Text($0.label).tag($0.id) }
                    }
                }
                Section(tr("Account")) {
                    NavigationLink(tr("Change password")) { ChangePasswordView().paper() }
                    Button(tr("Download my data")) { openURL(model.webURL("settings")) }
                    Button(tr("Delete account…"), role: .destructive) { showDelete = true }
                }
                Section {
                    Button(tr("Privacy policy")) { openURL(model.webURL("privacy")) }
                    Button(tr("Terms of service")) { openURL(model.webURL("terms")) }
                }
            }
            Section {
                LabeledContent(tr("Server"), value: model.serverURL.host() ?? model.serverURL.absoluteString)
                Button(tr("Sign out"), role: .destructive) { Task { await model.signOut() } }
            }
        }
        .paper()
        .navigationTitle(tr("Settings"))
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showDelete) { DeleteAccountView() }
        .onAppear { home = model.roles?.homeAddress ?? "" }
    }

    private func saveHome() {
        Task {
            do {
                try await model.api.send("PUT", "/me/home", body: ["address": home])
                homeMsg = home.isEmpty ? tr("Removed.") : tr("Saved.")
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
                Button { open(n) } label: {
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: symbol(n.kind)).foregroundStyle(n.read ? Color.secondary : Color.accentColor).frame(width: 24)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(n.title).font(.barlow(.subheadline, n.read ? .regular : .semibold))
                        Text(n.body).font(.barlow(.caption)).foregroundStyle(.secondary)
                        Text(n.createdAt, format: .relative(presentation: .named)).font(.barlow(.caption2)).foregroundStyle(.tertiary)
                    }
                    Spacer(minLength: 0)
                    if n.path != nil || n.eventId != nil { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary) }
                }
                .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .overlay { if items.isEmpty { ContentUnavailableView(tr("You're all caught up"), systemImage: "bell.slash") } }
            .navigationTitle(tr("Notifications"))
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button(tr("Done")) { dismiss() } }
                ToolbarItem(placement: .topBarLeading) {
                    Button(tr("Mark all read")) {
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

    /// Opens what the notice is about (a form to sign, an event…) once this sheet has closed.
    private func open(_ n: AppNotification) {
        let link = n.path.flatMap { AppLink(path: $0) } ?? n.eventId.map { AppLink.event($0) }
        Task { try? await model.api.send("POST", "/notifications/read", body: ["ids": JSONValue.array([.string(n.id)])]) }
        guard let link else { return }
        dismiss()
        Task {
            try? await Task.sleep(for: .milliseconds(450))
            model.open(link)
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
        case "form_reminder": "signature"
        case "family_link": "link"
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
                SecureField(tr("Current password"), text: $current).textContentType(.password)
                SecureField(tr("New password (8+ characters)"), text: $new).textContentType(.newPassword)
                SecureField(tr("Confirm new password"), text: $confirm).textContentType(.newPassword)
            } footer: {
                Text(tr("Your other devices will be signed out."))
            }
            ErrorBanner(message: error)
            Button(tr("Change password")) {
                Task {
                    busy = true
                    defer { busy = false }
                    do {
                        try await model.changePassword(current: current, new: new)
                        dismiss()
                    } catch { self.error = error.userMessage }
                }
            }
            .disabled(busy || current.isEmpty || new.count < 8 || new != confirm)
        }
        .navigationTitle(tr("Change password"))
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
                    Text(tr("This can't be undone. Your account is deleted straight away."))
                    if model.user?.isGuardian == true {
                        Text(tr("If you're the last guardian in your household, your children's profiles and logins are deleted too."))
                    }
                    Text(tr("Messages you posted in team chats stay, without your name."))
                }
                .font(.barlow(.subheadline))
                Section(tr("Enter your password to confirm")) {
                    SecureField(tr("Password"), text: $password).textContentType(.password)
                }
                ErrorBanner(message: error)
                Button(tr("Delete my account"), role: .destructive) {
                    Task {
                        busy = true
                        defer { busy = false }
                        do {
                            try await model.deleteAccount(password: password)
                            dismiss()
                        } catch { self.error = error.userMessage }
                    }
                }
                .disabled(busy || password.isEmpty)
            }
            .navigationTitle(tr("Delete account"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } } }
        }
    }
}
