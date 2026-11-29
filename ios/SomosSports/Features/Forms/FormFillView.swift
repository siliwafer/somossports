import SwiftUI

/// Fill in and sign a form for one of your players; staff see who's done. The form reads as
/// text with each answer in its sentence, filling in as the family types.
struct FormFillView: View {
    @Environment(AppModel.self) private var model
    let formId: String
    @State var playerId: String?
    @State private var form: TLForm?
    @State private var todos: [FormTodo] = []
    @State private var status: FormStatus?
    @State private var answers: [String: String] = [:]
    @State private var signed = ""
    @State private var consent = false
    @State private var busy = false
    @State private var justSigned: (responseId: String, name: String)?
    @State private var error: String?
    @State private var alsoChat = true
    @State private var reminded: String?
    @State private var reminding = false
    @State private var editing = false

    var body: some View {
        Form {
            if let form {
                Section { Text(form.from).font(.barlow(.caption)).foregroundStyle(.secondary) }
                if let j = justSigned {
                    Section {
                        Label(todos.isEmpty ? tr("Signed for {0}. Thank you.", j.name) : tr("Signed for {0}. One more to go below.", j.name), systemImage: "checkmark.seal.fill")
                            .foregroundStyle(Theme.going)
                        FormPdfButton(responseId: j.responseId, title: tr("Your signed copy (PDF)"), fileName: "\(form.title) - \(j.name)")
                    }
                }
                if let todo {
                    if todos.count > 1 {
                        Picker(tr("For"), selection: Binding(get: { todo.playerId }, set: { playerId = $0 })) {
                            ForEach(todos) { Text($0.playerName).tag($0.playerId) }
                        }
                    }
                    if !(form.body ?? "").isEmpty {
                        Section { FormDocView(doc: form.body, fields: form.fields, values: values(form, todo)).padding(.vertical, 6) }
                    }
                    let ordered = orderedFields(form)
                    if !ordered.isEmpty {
                        Section { ForEach(ordered) { f in field(f) } } header: { Text(tr("Fill in")) }
                    }
                    Section {
                        TextField(tr("Type your full name to sign"), text: $signed).textContentType(.name)
                        Toggle(isOn: $consent) {
                            Text(tr("I agree to sign electronically. My typed name is my signature, the same as signing on paper, and I agree to get my copy of this record electronically.")).font(.barlow(.callout))
                        }
                        .tint(Theme.pitch)
                    } header: { Text(tr("Sign")) } footer: {
                        Text(tr("Signing for {0}. We keep a sealed record of what you signed, with the date, time and your device, and you'll get a copy.", todo.playerName)).font(.barlow(.footnote))
                    }
                    Button(tr("Sign and submit")) { submit(todo) }
                        .font(.barlow(.body, .bold))
                        .disabled(busy || !consent || signed.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                if let mine = form.signed, !mine.isEmpty {
                    Section {
                        ForEach(mine) { s in
                            VStack(alignment: .leading, spacing: 4) {
                                Text("\(s.playerName) · \(when(s.signedAt))").font(.barlow(.callout))
                                FormPdfButton(responseId: s.responseId, title: tr("PDF"), fileName: "\(form.title) - \(s.playerName)")
                            }
                        }
                    } header: { Text(tr("Your signed copies")) }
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
                                        if let a = r.answers[f.id], !a.isEmpty { LabeledContent(f.label, value: FormDoc.answerText(f, a)).font(.barlow(.caption)) }
                                    }
                                    LabeledContent(tr("Signed"), value: "\(r.signedName), \(when(r.signedAt))").font(.barlow(.caption))
                                    LabeledContent(tr("Record"), value: r.sealed == true ? (r.timestampedAt != nil ? tr("Sealed and timestamped") : tr("Sealed; timestamp pending")) : tr("Signed before sealed records")).font(.barlow(.caption))
                                    FormPdfButton(responseId: r.id, title: tr("Signed copy (PDF)"), fileName: "\(form.title) - \(p.name)").font(.barlow(.caption))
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
        .toolbar {
            if form?.editable == true {
                ToolbarItem(placement: .primaryAction) { Button(tr("Edit")) { editing = true } }
            }
        }
        .sheet(isPresented: $editing) {
            if let form { FormEditorSheet(mode: .edit(form)) { _ in Task { await load() } } }
        }
        .task { await load() }
        .refreshable { await load() }
    }

    private var todo: FormTodo? { todos.first { $0.playerId == playerId } ?? todos.first }

    private func when(_ d: Date) -> String { d.formatted(Date.FormatStyle(date: .abbreviated, time: .shortened).locale(L10n.locale)) }

    /// Fields in the order families meet them: in the text first, then the questions after it.
    private func orderedFields(_ form: TLForm) -> [FormField] {
        let placed = FormDoc.placedIds(form.body, fields: form.fields).compactMap { id in form.fields.first { $0.id == id } }
        return placed + FormDoc.questions(form.body, fields: form.fields)
    }

    /// What reads in the text right now: the player's details, the typed name, today, and the answers so far.
    private func values(_ form: TLForm, _ todo: FormTodo) -> [String: String] {
        var v: [String: String] = [:]
        if let a = todo.auto {
            v["player"] = a.player
            if let b = a.birthdate, !b.isEmpty { v["birthdate"] = FormDoc.longDay(b) }
            v["team"] = a.team
        }
        let name = signed.trimmingCharacters(in: .whitespaces)
        if !name.isEmpty { v["signer"] = name }
        v["date"] = FormDoc.longDay(Date())
        for f in form.fields {
            if let a = answers[f.id], !a.isEmpty { v[f.id] = f.type == "date" ? FormDoc.longDay(a) : FormDoc.answerText(f, a) }
        }
        return v
    }

    @ViewBuilder private func field(_ f: FormField) -> some View {
        let b = Binding(get: { answers[f.id] ?? "" }, set: { answers[f.id] = $0 })
        let label = f.label + (f.required ? " *" : "")
        switch f.type {
        case "longtext": TextField(label, text: b, axis: .vertical).lineLimit(2...5)
        case "yesno": Picker(label, selection: b) { Text(tr("Choose")).tag(""); Text(tr("Yes")).tag("yes"); Text(tr("No")).tag("no") }
        case "checkbox":
            Toggle(label, isOn: Binding(get: { b.wrappedValue == "yes" }, set: { b.wrappedValue = $0 ? "yes" : "" })).tint(Theme.pitch)
        case "date":
            // Stored as YYYY-MM-DD, like the web's date field.
            let day = Binding<Date>(get: { FormDoc.day(b.wrappedValue) ?? Date() }, set: { b.wrappedValue = FormDoc.dayString($0) })
            if b.wrappedValue.isEmpty {
                Button(label) { b.wrappedValue = FormDoc.dayString(Date()) }
            } else {
                DatePicker(label, selection: day, displayedComponents: .date)
            }
        default: TextField(label, text: b)
        }
    }

    private func load() async {
        do {
            form = try await model.api.get("/forms/\(formId)")
            let all: [FormTodo] = try await model.api.get("/forms/todo")
            todos = all.filter { $0.form.id == formId }
            if playerId == nil || !todos.contains(where: { $0.playerId == playerId }) { playerId = todos.first?.playerId }
            if form?.canManage == true { status = try await model.api.get("/forms/\(formId)/responses") }
            error = nil
        } catch is CancellationError {} catch { self.error = error.userMessage }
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

    private func submit(_ todo: FormTodo) {
        busy = true
        Task {
            defer { busy = false }
            do {
                let body: JSONBody = [
                    "playerId": .string(todo.playerId),
                    "answers": .object(answers.filter { !$0.value.isEmpty }.mapValues { .string($0) }),
                    "signedName": .string(signed.trimmingCharacters(in: .whitespaces)),
                    "consent": .bool(consent),
                    // The device's own date, so "Date signed" is the day the family sees.
                    "today": .string(FormDoc.dayString(Date())),
                ]
                let r: FormSignResult = try await model.api.send("POST", "/forms/\(formId)/responses", body: body)
                justSigned = (r.responseId, todo.playerName)
                answers = [:]
                consent = false
                error = nil
                await load()
            } catch { self.error = error.userMessage }
        }
    }
}
