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

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Image(systemName: "calendar.badge.checkmark")
                            .font(.system(size: 44))
                            .foregroundStyle(.tint)
                        Text("TeamLedger").font(.largeTitle.bold())
                        Text("Every kid, every team, every game, all in one place.")
                            .foregroundStyle(.secondary)
                    }
                    .listRowBackground(Color.clear)
                    .padding(.vertical, 8)
                }
                Section {
                    TextField("Email", text: $email)
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("Password", text: $password)
                        .textContentType(.password)
                }
                if let error {
                    Section { ErrorBanner(message: error) }
                }
                Section {
                    Button {
                        Task { await signIn() }
                    } label: {
                        HStack { Spacer(); if busy { ProgressView() } else { Text("Sign in").bold() }; Spacer() }
                    }
                    .disabled(busy || email.isEmpty || password.isEmpty)
                    Button("Forgot password?") { openURL(model.webURL("forgot")) }
                    Button("Create a family account") { showSignup = true }
                }
                #if DEBUG
                Section("Try a demo account") {
                    ForEach([("Ana (parent)", "ana"), ("Leo (14, player)", "leo"), ("Coach Dana", "coach.dana")], id: \.1) { label, who in
                        Button(label) {
                            email = "\(who)@demo.teamledger.app"
                            password = "teamledger-demo"
                        }
                    }
                }
                #endif
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Server", systemImage: "server.rack") { showServer = true }
                }
            }
            .sheet(isPresented: $showSignup) { SignupView() }
            .sheet(isPresented: $showServer) { ServerSettingsView() }
        }
    }

    private func signIn() async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await model.login(email: email.trimmingCharacters(in: .whitespaces), password: password)
        } catch {
            self.error = error.localizedDescription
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
    @State private var householdName = ""
    @State private var inviteCode = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section(footer: Text("Each parent and guardian gets their own login. Add your kids next.")) {
                    TextField("Your name", text: $name).textContentType(.name)
                    TextField("Email", text: $email)
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                    SecureField("Password (8+ characters)", text: $password).textContentType(.newPassword)
                }
                Section(footer: Text("Joining a co-parent's household or a team as a coach? Enter the code they sent you.")) {
                    TextField("Household name, e.g. Rivera family", text: $householdName)
                    TextField("Invite code (optional)", text: $inviteCode)
                        .textInputAutocapitalization(.characters)
                }
                if let error { Section { ErrorBanner(message: error) } }
                Section {
                    Text("By creating an account you confirm you're 18 or older and agree to the terms and privacy policy. We'll email you a link to confirm your address.")
                        .font(.footnote).foregroundStyle(.secondary)
                    Button("Terms of service") { openURL(model.webURL("terms")) }.font(.footnote)
                    Button("Privacy policy") { openURL(model.webURL("privacy")) }.font(.footnote)
                }
            }
            .navigationTitle("Create account")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") { Task { await submit() } }
                        .disabled(busy || name.isEmpty || email.isEmpty || password.count < 8)
                }
            }
        }
    }

    private func submit() async {
        busy = true
        defer { busy = false }
        do {
            try await model.signup(name: name, email: email, password: password, householdName: householdName, inviteCode: inviteCode)
            dismiss()
        } catch {
            self.error = error.localizedDescription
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
                Section(footer: Text("For local development use http://localhost:5173 in the Simulator, or your Mac's LAN address on a device.")) {
                    TextField("https://", text: $address)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
            }
            .navigationTitle("Server")
            .onAppear { address = model.serverURL.absoluteString }
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        if let url = URL(string: address), url.scheme != nil { model.serverURL = url }
                        dismiss()
                    }
                }
            }
        }
    }
}
