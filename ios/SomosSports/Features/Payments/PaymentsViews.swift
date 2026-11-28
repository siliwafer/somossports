import SwiftUI

/// What your family owes and has paid (and league fees for teams you coach).
/// Paying opens Stripe Checkout in the browser.
struct PaymentsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase
    @State private var p: MyPayments?
    @State private var error: String?

    var body: some View {
        List {
            if let p {
                if p.provider == "test" { Text(tr("Development server: paying marks it paid without charging a card.")).font(.barlow(.caption)).foregroundStyle(.secondary).listRowBackground(Color.clear) }
                if p.provider == nil { Text(tr("Card payments aren't set up on this server yet. Your coach or league can mark cash or checks as paid.")).font(.barlow(.caption)).foregroundStyle(.secondary).listRowBackground(Color.clear) }
                Section {
                    ForEach(p.due) { l in
                        LineRow(line: l) {
                            if l.canPay && p.provider != nil { Button(tr("Pay")) { pay(l) }.buttonStyle(.borderedProminent) }
                        }
                    }
                    if p.due.isEmpty { Text(tr("Nothing due. You're all paid up.")).foregroundStyle(.secondary) }
                } header: { SectionHeading(tr("Due")) }
                .listRowBackground(Theme.card)
                if !p.paid.isEmpty {
                    Section {
                        ForEach(p.paid) { l in LineRow(line: l) { EmptyView() } }
                    } header: { SectionHeading(tr("History")) }
                    .listRowBackground(Theme.card)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(tr("Payments"))
        .task { await load() }
        .refreshable { await load() }
        // Back from the browser: check whether it went through.
        .onChange(of: phase) { _, now in if now == .active { Task { await load() } } }
    }

    private func load() async {
        do { p = try await model.api.get("/payments"); error = nil } catch is CancellationError {} catch { self.error = error.userMessage }
    }

    private func pay(_ l: PaymentLine) {
        Task {
            do {
                let c: CheckoutURL = try await model.api.send("POST", "/payments/\(l.id)/checkout")
                if let url = model.absolute(c.url) { openURL(url) }
                await load()
            } catch { self.error = error.userMessage }
        }
    }
}

struct LineRow<Trailing: View>: View {
    let line: PaymentLine
    @ViewBuilder let trailing: () -> Trailing
    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("\(line.title)\(line.playerName.map { " · \($0)" } ?? "")").font(.barlow(.body, .semibold))
                Text(detail).font(.barlow(.caption)).foregroundStyle(.secondary)
            }
            Spacer()
            Text(money(line.amountCents)).font(Theme.display(18, relativeTo: .headline)).monospacedDigit().foregroundStyle(line.status == "waived" ? .secondary : .primary)
            trailing()
        }
    }
    private var detail: String {
        var parts = [line.from]
        if line.teamId != nil { parts.append(line.payer) }
        switch line.status {
        case "paid": parts.append(tr(line.method == "cash" ? "paid in cash or check {0}" : "paid {0}", line.paidAt?.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted).locale(L10n.locale)) ?? ""))
        case "waived": parts.append(tr("waived"))
        default: if let d = line.dueAt { parts.append(tr("due {0}", d.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted).locale(L10n.locale)))) }
        }
        return parts.joined(separator: " · ")
    }
}

/// Fill in and sign a form for one of your players; staff see who's done.
struct FormFillView: View {
    @Environment(AppModel.self) private var model
    let formId: String
    @State var playerId: String?
    @State private var form: TLForm?
    @State private var todos: [FormTodo] = []
    @State private var status: FormStatus?
    @State private var answers: [String: String] = [:]
    @State private var signed = ""
    @State private var done = false
    @State private var error: String?
    @State private var alsoChat = true
    @State private var reminded: String?
    @State private var reminding = false

    var body: some View {
        Form {
            if let form {
                Section { Text(form.from).font(.barlow(.caption)).foregroundStyle(.secondary) }
                if !todos.isEmpty {
                    if todos.count > 1 {
                        Picker(tr("For"), selection: Binding(get: { playerId ?? todos[0].playerId }, set: { playerId = $0 })) {
                            ForEach(todos) { Text($0.playerName).tag($0.playerId) }
                        }
                    }
                    if let body = form.body { Section { Text(body).font(.barlow(.callout)) } }
                    Section {
                        ForEach(form.fields) { f in field(f) }
                        TextField(tr("Type your full name to sign"), text: $signed).textContentType(.name)
                    } footer: {
                        Text(tr("Signing for {0}. Your name, the date and time are recorded.", who)).font(.barlow(.footnote))
                    }
                    Button(tr("Sign and submit")) { submit() }.font(.barlow(.body, .bold))
                } else if done {
                    Label(tr("Signed. Thank you."), systemImage: "checkmark.seal.fill").foregroundStyle(Theme.going)
                }
                if status != nil {
                    Section {
                        Button(tr("Remind who hasn't signed"), systemImage: "bell.badge") { remind(form) }
                            .disabled(reminding || form.done >= form.total)
                        if form.teamId != nil { Toggle(tr("Also post in the parents chat"), isOn: $alsoChat).tint(Theme.pitch) }
                        ShareLink(item: model.webURL("forms/\(form.id)"), subject: Text(form.title), message: Text(tr("Please fill in and sign: {0}", form.title))) {
                            Label(tr("Share link"), systemImage: "square.and.arrow.up")
                        }
                        if let reminded { Label(reminded, systemImage: "checkmark.circle.fill").foregroundStyle(Theme.going).font(.barlow(.callout)) }
                    } footer: {
                        Text(tr("Remind sends a notification to every family that hasn't signed. Tapping it opens this form for their player.")).font(.barlow(.footnote))
                    }
                }
                if let status {
                    Section {
                        ForEach(status.players) { p in
                            DisclosureGroup {
                                if let r = p.response {
                                    ForEach(form.fields) { f in
                                        if let a = r.answers[f.id] { LabeledContent(f.label, value: a).font(.barlow(.caption)) }
                                    }
                                    LabeledContent(tr("Signed"), value: "\(r.signedName), \(r.signedAt.formatted(Date.FormatStyle(date: .abbreviated, time: .shortened).locale(L10n.locale)))").font(.barlow(.caption))
                                } else { Text(tr("Not filled in yet")).font(.barlow(.caption)).foregroundStyle(.secondary) }
                            } label: {
                                HStack { Text(p.name); Spacer(); Text(p.response == nil ? tr("Missing") : tr("Signed")).font(.barlow(.caption, .bold)).foregroundStyle(p.response == nil ? Theme.cone : Theme.going) }
                            }
                        }
                    } header: { Text(tr("Responses {0}/{1}", form.done, form.total)) }
                }
            }
            ErrorBanner(message: error)
        }
        .navigationTitle(form?.title ?? tr("Form"))
        .task { await load() }
    }

    private let formDay: DateFormatter = { let d = DateFormatter(); d.calendar = Calendar(identifier: .gregorian); d.locale = Locale(identifier: "en_US_POSIX"); d.dateFormat = "yyyy-MM-dd"; return d }()

    private var who: String { todos.first { $0.playerId == (playerId ?? todos.first?.playerId) }?.playerName ?? "" }

    @ViewBuilder private func field(_ f: FormField) -> some View {
        let b = Binding(get: { answers[f.id] ?? "" }, set: { answers[f.id] = $0 })
        switch f.type {
        case "longtext": TextField(f.label + (f.required ? " *" : ""), text: b, axis: .vertical).lineLimit(2...5)
        case "yesno": Picker(f.label, selection: b) { Text(tr("Choose")).tag(""); Text(tr("Yes")).tag("yes"); Text(tr("No")).tag("no") }
        case "date":
            // Stored as YYYY-MM-DD, like the web's date field.
            let day = Binding<Date>(get: { formDay.date(from: b.wrappedValue) ?? Date() }, set: { b.wrappedValue = formDay.string(from: $0) })
            if b.wrappedValue.isEmpty {
                Button(f.label + (f.required ? " *" : "")) { b.wrappedValue = formDay.string(from: Date()) }
            } else {
                DatePicker(f.label + (f.required ? " *" : ""), selection: day, displayedComponents: .date)
            }
        default: TextField(f.label + (f.required ? " *" : ""), text: b)
        }
    }

    private func load() async {
        do {
            form = try await model.api.get("/forms/\(formId)")
            let all: [FormTodo] = try await model.api.get("/forms/todo")
            todos = all.filter { $0.form.id == formId }
            if playerId == nil || !todos.contains(where: { $0.playerId == playerId }) { playerId = todos.first?.playerId }
            if form?.canManage == true { status = try await model.api.get("/forms/\(formId)/responses") }
        } catch { self.error = error.userMessage }
    }

    private func remind(_ form: TLForm) {
        reminding = true
        Task {
            defer { reminding = false }
            do {
                let r: RemindResult = try await model.api.send("POST", "/forms/\(form.id)/remind", body: ["chat": JSONValue.bool(alsoChat && form.teamId != nil)])
                reminded = r.players == 0 ? tr("Everyone has signed.") : r.posted ? tr("Reminded {0} families and posted in the parents chat.", r.people) : tr("Reminded {0} families.", r.people)
                error = nil
            } catch { self.error = error.userMessage }
        }
    }

    private func submit() {
        guard let pid = playerId ?? todos.first?.playerId else { return }
        Task {
            do {
                var body: JSONBody = ["playerId": .string(pid), "signedName": .string(signed)]
                body["answers"] = .object(answers.mapValues { .string($0) })
                try await model.api.send("POST", "/forms/\(formId)/responses", body: body)
                done = true
                answers = [:]
                todos.removeAll { $0.playerId == pid }
                playerId = todos.first?.playerId
                error = nil
            } catch { self.error = error.userMessage }
        }
    }
}

nonisolated struct RemindResult: Decodable, Sendable { let players: Int; let people: Int; let posted: Bool }
