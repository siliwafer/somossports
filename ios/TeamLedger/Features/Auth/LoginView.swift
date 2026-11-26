import SwiftUI

struct LoginView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var email = ""
    @State private var password = ""
    @State private var error: String?
    @State private var busy = false
    @State private var showSignup = false
    @State private var showServer = false

    private enum Field { case email, password }
    @FocusState private var focus: Field?

    private var canSubmit: Bool { !busy && !email.isEmpty && !password.isEmpty }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    hero

                    VStack(spacing: 12) {
                        AuthField(systemImage: "envelope") {
                            TextField(tr("Email"), text: $email)
                                .textContentType(.username)
                                .keyboardType(.emailAddress)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .focused($focus, equals: .email)
                                .submitLabel(.next)
                                .onSubmit { focus = .password }
                        }
                        AuthField(systemImage: "lock") {
                            SecureField(tr("Password"), text: $password)
                                .textContentType(.password)
                                .focused($focus, equals: .password)
                                .submitLabel(.go)
                                .onSubmit { if canSubmit { Task { await signIn() } } }
                        }
                        if let error { ErrorBanner(message: error) }
                    }

                    VStack(spacing: 14) {
                        Button {
                            focus = nil
                            Task { await signIn() }
                        } label: {
                            ZStack {
                                Text(tr("Sign in")).opacity(busy ? 0 : 1)
                                if busy { ProgressView().tint(.white) }
                            }
                            .font(.barlow(.headline, .bold))
                            .frame(maxWidth: .infinity, minHeight: 52)
                        }
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                        .tint(Theme.accent)
                        .disabled(!canSubmit)

                        Button(tr("Forgot password?")) { openURL(model.webURL("forgot")) }
                            .font(.barlow(.subheadline, .semibold))
                            .foregroundStyle(Theme.accentText)
                    }

                    VStack(spacing: 10) {
                        HStack(spacing: 10) {
                            Rectangle().fill(Theme.line).frame(height: 1)
                            Text(tr("New here?")).font(.barlow(.footnote)).foregroundStyle(Theme.muted).fixedSize()
                            Rectangle().fill(Theme.line).frame(height: 1)
                        }
                        Button { showSignup = true } label: {
                            Text(tr("Create an account"))
                                .font(.barlow(.headline, .semibold))
                                .frame(maxWidth: .infinity, minHeight: 50)
                        }
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.capsule)
                        .tint(Theme.accentText)
                    }

                    #if DEBUG
                    VStack(alignment: .leading, spacing: 8) {
                        Kicker(tr("Try a demo account"))
                        HStack(spacing: 8) {
                            ForEach([(tr("Ana (parent)"), "ana"), (tr("Leo (14, player)"), "leo"), (tr("Coach Dana"), "coach.dana")], id: \.1) { label, who in
                                Button(label) {
                                    email = "\(who)@demo.teamledger.app"
                                    password = "teamledger-demo"
                                }
                                .font(.barlow(.caption, .semibold))
                                .buttonStyle(.bordered)
                                .buttonBorderShape(.capsule)
                                .tint(.secondary)
                            }
                        }
                    }
                    #endif
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 24)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.paper)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(tr("Server"), systemImage: "server.rack") { showServer = true }
                }
            }
            .sheet(isPresented: $showSignup) { SignupView() }
            .sheet(isPresented: $showServer) { ServerSettingsView() }
        }
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Pennant(size: 32)
                Text("\(Text(tr("TEAM")).foregroundStyle(Color.white))\(Text(tr("LEDGER")).foregroundStyle(Color(light: 0x8296FF, dark: 0x8296FF)))")
                    .font(Theme.heavy(26))
            }
            Text("\(Text(tr("EVERY KID.\nEVERY GAME.")))\n\(Text(tr("ONE CALENDAR.")).foregroundStyle(Color(light: 0x8296FF, dark: 0x8296FF)))")
                .font(Theme.heavy(42))
                .lineSpacing(-4)
                .foregroundStyle(Color.white)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
        .background {
            ZStack {
                Color(light: 0x0A0D15, dark: 0x141923)
                // Kit stripes fading in from the right.
                KitStripes().environment(\.colorScheme, .dark)
            }
        }
        .clipShape(.rect(cornerRadius: 16))
    }

    private func signIn() async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await model.login(email: email.trimmingCharacters(in: .whitespaces), password: password)
        } catch {
            self.error = error.userMessage
        }
    }
}

struct SignupView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var inviteCode = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section(footer: Text(tr("One login for everything you do in sports. Next, tell us your role: parent, player, coach, ref or league organizer."))) {
                    TextField(tr("Your name"), text: $name).textContentType(.name)
                    TextField(tr("Email"), text: $email)
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                    SecureField(tr("Password (8+ characters)"), text: $password).textContentType(.newPassword)
                }
                Section(footer: Text(tr("Got a code from a team, club or family member? Enter it to join them."))) {
                    TextField(tr("Invite code (optional)"), text: $inviteCode)
                        .textInputAutocapitalization(.characters)
                }
                if let error { Section { ErrorBanner(message: error) } }
                Section {
                    Text(tr("By creating an account you confirm you're 18 or older and agree to the terms and privacy policy. We'll email you a link to confirm your address."))
                        .font(.barlow(.footnote)).foregroundStyle(.secondary)
                    Button(tr("Terms of service")) { openURL(model.webURL("terms")) }.font(.barlow(.footnote))
                    Button(tr("Privacy policy")) { openURL(model.webURL("privacy")) }.font(.barlow(.footnote))
                }
            }
            .navigationTitle(tr("Create account"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Create")) { Task { await submit() } }
                        .disabled(busy || name.isEmpty || email.isEmpty || password.count < 8)
                }
            }
        }
    }

    private func submit() async {
        busy = true
        defer { busy = false }
        do {
            try await model.signup(name: name, email: email, password: password, householdName: "", inviteCode: inviteCode)
            dismiss()
        } catch {
            self.error = error.userMessage
        }
    }
}

struct ServerSettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var address = ""

    var body: some View {
        NavigationStack {
            Form {
                Section(footer: Text(tr("For local development use http://localhost:5173 in the Simulator, or your Mac's LAN address on a device."))) {
                    TextField(tr("https://"), text: $address)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
            }
            .navigationTitle(tr("Server"))
            .onAppear { address = model.serverURL.absoluteString }
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Save")) {
                        if let url = URL(string: address), url.scheme != nil { model.serverURL = url }
                        dismiss()
                    }
                }
            }
        }
    }
}

/// A sign-in text field: icon, rounded card, outline when focused.
private struct AuthField<Content: View>: View {
    let systemImage: String
    @ViewBuilder var content: Content

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: systemImage)
                .font(.system(size: 16, weight: .medium))
                .foregroundStyle(Theme.muted)
                .frame(width: 20)
            content.font(.barlow(.body))
        }
        .padding(.horizontal, 16)
        .frame(minHeight: 52)
        .background(Theme.card, in: .rect(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.line, lineWidth: 1))
    }
}
