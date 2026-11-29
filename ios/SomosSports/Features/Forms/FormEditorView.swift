import SwiftUI

/// What the editor is working on: a new form for a team or league (starting from the built-in
/// waiver, medical form or a blank one), or changes to one nobody has signed yet.
enum FormEditorMode {
    case new(teamId: String?, leagueId: String?, kind: String)
    case edit(TLForm)
}

/// Opens the editor in a sheet for a new form ("Add a form" on a team, "+ League form" on a league).
struct NewFormTarget: Identifiable, Hashable {
    let teamId: String?
    let leagueId: String?
    let kind: String
    var id: String { "\(teamId ?? "")|\(leagueId ?? "")|\(kind)" }
    var mode: FormEditorMode { .new(teamId: teamId, leagueId: leagueId, kind: kind) }
}

/// The editor in its own navigation stack. A new form opens once it's saved; an edit closes the sheet.
struct FormEditorSheet: View {
    @Environment(\.dismiss) private var dismiss
    let mode: FormEditorMode
    var onSaved: (TLForm) -> Void = { _ in }
    @State private var saved: TLForm?

    var body: some View {
        NavigationStack {
            if let saved {
                FormFillView(formId: saved.id, playerId: nil).paper()
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button(tr("Done")) { dismiss() } } }
            } else {
                FormEditorView(mode: mode) { f in
                    onSaved(f)
                    if case .edit = mode { dismiss() } else { saved = f }
                }
                .paper()
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } } }
            }
        }
    }
}

/// Write a form the way it should read once signed. Blanks go right in the sentences as
/// [[Field name]]; each one fills in to exactly what the family writes. Fields not in the text
/// are asked after it. Same rules as the web editor (FormEditor.svelte).
struct FormEditorView: View {
    @Environment(AppModel.self) private var model
    let mode: FormEditorMode
    let onSaved: (TLForm) -> Void

    @State private var loaded = false
    @State private var title = ""
    @State private var text = ""
    @State private var selection: TextSelection?
    @State private var fields: [FormField] = []
    /// Fields the text made by itself; one the text no longer uses goes away on save.
    @State private var fromText: Set<String> = []
    @State private var adding: AddDraft?
    @State private var error: String?
    @State private var busy = false

    static let types: [(id: String, label: String)] = [
        ("text", "Short answer"), ("longtext", "Long answer"), ("date", "Date"), ("yesno", "Yes or no"), ("checkbox", "Checkbox (I agree)"),
    ]

    struct AddDraft: Identifiable { let id = UUID(); var label = ""; var type = "text"; var required = true; var inText = true }

    private var isNew: Bool { if case .new = mode { return true } else { return false } }

    private var navTitle: String {
        switch mode {
        case .edit: tr("Edit form")
        case .new(_, _, let kind): kind == "waiver" ? tr("New waiver") : kind == "medical" ? tr("New medical form") : tr("New form")
        }
    }

    // What gets saved, worked out from the text and the fields.
    private var stored: (body: String, fields: [FormField]) { FormDoc.fromEditor(text, fields: fields) }
    private var placed: Set<String> { let s = stored; return Set(FormDoc.placedIds(s.body, fields: s.fields)) }
    private var kept: [FormField] { let p = placed; return fields.filter { !fromText.contains($0.id) || p.contains($0.id) } }

    private var sample: [String: String] {
        ["player": tr("Mia Rivera"), "birthdate": tr("March 4, 2015"), "team": tr("Your team"), "signer": tr("Ana Rivera"), "date": FormDoc.longDay(Date())]
    }

    var body: some View {
        Form {
            if let error { ErrorBanner(message: error) }
            if loaded { editor } else if error == nil { ProgressView().frame(maxWidth: .infinity) }
        }
        .navigationTitle(navTitle)
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .onChange(of: text) { sync() }
        .sheet(item: $adding) { d in AddFieldSheet(draft: d, exists: exists) { add($0) } }
    }

    @ViewBuilder private var editor: some View {
        Section(tr("Title")) {
            TextField(tr("Title"), text: $title, prompt: Text(tr("e.g. Travel consent")))
        }

        Section {
            Text(tr("Put a blank right in the sentence; it fills in to fit the answer.")).font(.barlow(.caption)).foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 6) {
                Text(tr("Fills in by itself:")).font(.barlow(.caption)).foregroundStyle(.secondary)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(FormDoc.autoFields, id: \.id) { a in
                            Button(tr(a.label)) { insert("[[\(tr(a.label))]]") }
                                .buttonStyle(.bordered).controlSize(.small).font(.barlow(.caption, .semibold))
                        }
                    }
                }
            }
            ZStack(alignment: .topLeading) {
                if text.isEmpty {
                    Text(tr("I, [[Signer name]], give permission for [[Player name]] to travel with [[Team]]. In an emergency, call [[Emergency phone]]."))
                        .font(.system(.callout, design: .monospaced)).foregroundStyle(.tertiary)
                        .padding(.top, 8).padding(.leading, 5).allowsHitTesting(false)
                }
                TextEditor(text: $text, selection: $selection)
                    .font(.system(.callout, design: .monospaced))
                    .scrollContentBackground(.hidden)
                    .frame(minHeight: 240)
            }
        } header: { Text(tr("Text")) } footer: {
            Text(tr("[[Name]] adds a blank. A blank line starts a new paragraph, # starts a heading and - starts a bullet.")).font(.barlow(.footnote))
        }

        Section {
            let p = placed
            ForEach(kept) { f in
                FieldRow(field: f, placed: p.contains(f.id),
                         rename: { rename(f.id, $0) },
                         setType: { t in update(f.id) { $0.type = t } },
                         setRequired: { r in update(f.id) { $0.required = r } },
                         remove: { remove(f.id) })
            }
            if kept.isEmpty { Text(tr("No fields yet. Families will just read it and sign.")).font(.barlow(.callout)).foregroundStyle(.secondary) }
            Button(tr("Add a field"), systemImage: "plus") { adding = AddDraft() }
        } header: { Text(tr("Fields")) }

        Section {
            VStack(alignment: .leading, spacing: 12) {
                Text(title.isEmpty ? tr("Untitled form") : title).font(.barlow(.title3, .bold))
                let s = stored
                FormDocView(doc: s.body, fields: kept, values: sample)
                ForEach(FormDoc.questions(s.body, fields: kept)) { f in
                    if f.type == "checkbox" {
                        Label(f.label + (f.required ? " *" : ""), systemImage: "square").font(.barlow(.callout))
                    } else {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(f.label + (f.required ? " *" : "")).font(.barlow(.caption)).foregroundStyle(.secondary)
                            Text(tr(Self.types.first { $0.id == f.type }?.label ?? "Short answer")).font(.barlow(.callout)).foregroundStyle(.tertiary)
                            Divider()
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(tr("Signature")).font(.barlow(.caption)).foregroundStyle(.secondary)
                    Text(sample["signer"] ?? "").font(.barlow(.title2, .bold))
                    Rectangle().frame(width: 220, height: 1.5)
                }
            }
            .padding(.vertical, 6)
        } header: { Text(tr("Preview")) } footer: {
            Text(tr("Shown with sample names. Each family sees their own player, team and the date.")).font(.barlow(.footnote))
        }

        Section {
            Button(isNew ? tr("Create and send to families") : tr("Save changes")) { save() }
                .font(.barlow(.body, .bold))
                .disabled(busy)
        } footer: {
            if isNew { Text(tr("Families get a notification to sign it. You can change the text until the first family signs.")).font(.barlow(.footnote)) }
        }
    }

    // MARK: Editing

    private func seed(title: String, body: String?, fields: [FormField]) {
        self.title = title
        self.fields = fields
        self.text = FormDoc.toEditor(body, fields: fields)
        loaded = true
    }

    private func load() async {
        guard !loaded else { return }
        switch mode {
        case .edit(let f): seed(title: f.title, body: f.body, fields: f.fields)
        case .new(_, _, let kind):
            do {
                let t: FormTemplate = try await model.api.get("/forms/templates/\(kind)")
                seed(title: t.title, body: t.body, fields: t.fields)
                error = nil
            } catch is CancellationError {} catch { self.error = error.userMessage }
        }
    }

    /// New [[labels]] typed in the text become fields as soon as they're closed.
    private func sync() {
        let r = FormDoc.fromEditor(text, fields: fields)
        guard r.fields.count > fields.count else { return }
        for f in r.fields.dropFirst(fields.count) { fromText.insert(f.id); fields.append(f) }
    }

    /// Puts a blank where the cursor is (or at the end).
    private func insert(_ token: String) {
        var at = text.endIndex
        var end = text.endIndex
        if let sel = selection, case .selection(let r) = sel.indices, r.upperBound <= text.endIndex {
            at = r.lowerBound
            end = r.upperBound
        }
        let before = String(text[..<at])
        let after = String(text[end...])
        let pad = before.last.map { $0.isWhitespace ? "" : " " } ?? ""
        text = before + pad + token + after
        selection = TextSelection(insertionPoint: text.index(text.startIndex, offsetBy: before.count + pad.count + token.count))
        sync()
    }

    private func exists(_ label: String) -> Bool {
        let l = label.trimmingCharacters(in: .whitespaces).lowercased()
        return fields.contains { $0.label.trimmingCharacters(in: .whitespaces).lowercased() == l } || FormDoc.autoFields.contains { tr($0.label).lowercased() == l }
    }

    private func add(_ d: AddDraft) {
        let label = d.label.trimmingCharacters(in: .whitespaces)
        guard !label.isEmpty else { return }
        var n = fields.count + 1
        while fields.contains(where: { $0.id == "q\(n)" }) { n += 1 }
        fields.append(FormField(id: "q\(n)", label: label, type: d.type, required: d.required))
        if d.inText { insert("[[\(label)]]") }
        adding = nil
    }

    private func update(_ id: String, _ change: (inout FormField) -> Void) {
        guard let i = fields.firstIndex(where: { $0.id == id }) else { return }
        change(&fields[i])
    }

    private func rename(_ id: String, _ next: String) {
        guard let i = fields.firstIndex(where: { $0.id == id }) else { return }
        let old = fields[i].label
        guard !next.isEmpty, next != old else { return }
        fields[i].label = next
        if !old.trimmingCharacters(in: .whitespaces).isEmpty { text = text.replacingOccurrences(of: "[[\(old)]]", with: "[[\(next)]]") }
    }

    private func remove(_ id: String) {
        guard let f = fields.first(where: { $0.id == id }) else { return }
        fields.removeAll { $0.id == id }
        text = text.replacingOccurrences(of: "[[\(f.label)]]", with: "")
    }

    private func save() {
        error = nil
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { error = tr("Give the form a title"); return }
        let keep = kept
        let names = keep.map { $0.label.trimmingCharacters(in: .whitespaces).lowercased() }
        if let i = names.indices.first(where: { names.firstIndex(of: names[$0]) != $0 }) {
            error = tr("Two fields are called “{0}”. Give each its own name.", keep[i].label)
            return
        }
        let body: JSONBody = [
            "title": .string(t),
            "body": .string(stored.body),
            "fields": .array(keep.map { f in
                .object(["id": .string(f.id), "label": .string(f.label.trimmingCharacters(in: .whitespaces)), "type": .string(f.type), "required": .bool(f.required)])
            }),
        ]
        busy = true
        Task {
            defer { busy = false }
            do {
                let saved: TLForm
                switch mode {
                case .edit(let f): saved = try await model.api.send("PATCH", "/forms/\(f.id)", body: body)
                case .new(let teamId, let leagueId, let kind):
                    var b = body
                    b["kind"] = .string(kind)
                    if let teamId { saved = try await model.api.send("POST", "/teams/\(teamId)/forms", body: b) }
                    else { saved = try await model.api.send("POST", "/leagues/\(leagueId ?? "")/forms", body: b) }
                }
                onSaved(saved)
            } catch { self.error = error.userMessage }
        }
    }
}

/// One field in the editor's list: its name (renaming updates the text), kind and whether it's required.
private struct FieldRow: View {
    let field: FormField
    let placed: Bool
    let rename: (String) -> Void
    let setType: (String) -> Void
    let setRequired: (Bool) -> Void
    let remove: () -> Void
    @State private var draft = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                TextField(tr("Field name"), text: $draft)
                    .font(.barlow(.body, .semibold))
                    .focused($focused)
                    .onSubmit(commit)
                Button(role: .destructive, action: remove) { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(tr("Remove field"))
            }
            HStack(spacing: 12) {
                Picker(tr("Kind"), selection: Binding(get: { field.type }, set: { setType($0) })) {
                    ForEach(FormEditorView.types, id: \.id) { Text(tr($0.label)).tag($0.id) }
                }
                .labelsHidden()
                .pickerStyle(.menu)
                .fixedSize()
                Toggle(tr("Required"), isOn: Binding(get: { field.required }, set: { setRequired($0) }))
                    .fixedSize()
                    .tint(Theme.pitch)
                    .font(.barlow(.caption))
                Spacer()
                Text(placed ? tr("In the text") : tr("After the text")).font(.barlow(.caption)).foregroundStyle(.secondary)
            }
        }
        .onAppear { draft = field.label }
        .onChange(of: field.label) { _, now in draft = now }
        .onChange(of: focused) { _, now in if !now { commit() } }
    }

    private func commit() {
        let next = draft.trimmingCharacters(in: .whitespaces)
        if next.isEmpty { draft = field.label } else { rename(next) }
    }
}

/// "Add a field": its name, kind, where it goes and whether it's required.
private struct AddFieldSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State var draft: FormEditorView.AddDraft
    let exists: (String) -> Bool
    let add: (FormEditorView.AddDraft) -> Void
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                if let error { ErrorBanner(message: error) }
                TextField(tr("Name"), text: $draft.label, prompt: Text(tr("e.g. Emergency phone")))
                Picker(tr("Kind"), selection: $draft.type) {
                    ForEach(FormEditorView.types, id: \.id) { Text(tr($0.label)).tag($0.id) }
                }
                Picker(tr("Where"), selection: $draft.inText) {
                    Text(tr("In the text, where the cursor is")).tag(true)
                    Text(tr("As a question after the text")).tag(false)
                }
                Toggle(tr("Required"), isOn: $draft.required).tint(Theme.pitch)
            }
            .navigationTitle(tr("Add a field"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Add")) {
                        let label = draft.label.trimmingCharacters(in: .whitespaces)
                        if exists(label) { error = tr("There's already a field called “{0}”.", label); return }
                        add(draft)
                    }
                    .disabled(draft.label.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
