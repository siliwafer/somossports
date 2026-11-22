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
                    VStack(alignment: .leading, spacing: 14) {
                        HStack(spacing: 10) {
                            Pennant(size: 32)
                            Text("\(Text(tr("TEAM")).foregroundStyle(Color(light: 0xEFEADC, dark: 0xEFEADC)))\(Text(tr("LEDGER")).foregroundStyle(Color(light: 0xF0521C, dark: 0xFF7440)))")
                                .font(Theme.display(24))
                        }
                        Text("\(Text(tr("EVERY KID.\nEVERY GAME.")))\n\(Text(tr("ONE CALENDAR.")).foregroundStyle(Color(light: 0xF0521C, dark: 0xFF7440)))")
                            .font(Theme.display(38, relativeTo: .largeTitle))
                            .lineSpacing(-2)
                            .foregroundStyle(Color(light: 0xEFEADC, dark: 0xEFEADC))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(20)
                    .background {
                        ZStack {
                            Color(light: 0x1D5B3C, dark: 0x1D5B3C)
                            // Mown stripes and a chalk centre circle.
                            VStack(spacing: 0) { ForEach(0..<6) { i in Rectangle().fill(i.isMultiple(of: 2) ? Color.clear : Color.black.opacity(0.07)) } }
                            Circle().stroke(Color.white.opacity(0.16), lineWidth: 2).frame(width: 150).offset(x: 120, y: 30)
                            Rectangle().fill(Color.white.opacity(0.16)).frame(width: 2).offset(x: 120)
                        }
                    }
                    .clipShape(.rect(cornerRadius: 8))
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }
                Section {
                    TextField(tr("Email"), text: $email)
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField(tr("Password"), text: $password)
                        .textContentType(.password)
                }
                if let error {
                    Section { ErrorBanner(message: error) }
                }
                Section {
                    Button {
                        Task { await signIn() }
                    } label: {
                        HStack { Spacer(); if busy { ProgressView() } else { Text(tr("Sign in")).bold() }; Spacer() }
                    }
                    .disabled(busy || email.isEmpty || password.isEmpty)
                    Button(tr("Forgot password?")) { openURL(model.webURL("forgot")) }
                    Button(tr("Create a family account")) { showSignup = true }
                }
                #if DEBUG
                Section(tr("Try a demo account")) {
                    ForEach([(tr("Ana (parent)"), "ana"), (tr("Leo (14, player)"), "leo"), (tr("Coach Dana"), "coach.dana")], id: \.1) { label, who in
                        Button(label) {
                            email = "\(who)@demo.teamledger.app"
                            password = "teamledger-demo"
                        }
                    }
                }
                #endif
            }
            .scrollContentBackground(.hidden)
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
                Section(footer: Text(tr("Each parent and guardian gets their own login. Add your kids next."))) {
                    TextField(tr("Your name"), text: $name).textContentType(.name)
                    TextField(tr("Email"), text: $email)
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                    SecureField(tr("Password (8+ characters)"), text: $password).textContentType(.newPassword)
                }
                Section(footer: Text(tr("Joining a co-parent's household or a team as a coach? Enter the code they sent you."))) {
                    TextField(tr("Household name, e.g. Rivera family"), text: $householdName)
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
