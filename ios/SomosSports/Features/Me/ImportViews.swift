import SwiftUI
import PhotosUI

// MARK: - Models (the API's import shapes, as much as the app shows)

nonisolated struct ImportScopeRef: Codable, Sendable, Hashable, Identifiable {
    var id: String { "\(kind):\(scopeId)" }
    let kind: String
    let scopeId: String
    let name: String
    enum CodingKeys: String, CodingKey { case kind, scopeId = "id", name }
}

nonisolated struct ImportSummaryItem: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let scope: ImportScopeRef
    let title: String
    let status: String
    let files: Int
    let ready: Int
    let waiting: Int
    let updatedAt: Date
}

nonisolated struct ImportsResponse: Codable, Sendable {
    let scopes: [ImportScopeRef]
    let imports: [ImportSummaryItem]
}

nonisolated struct ImportFileItem: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
    let size: Int
    let kind: String
    let status: String
    let note: String?
    let appliedSummary: String?
    /// After a roster is added: the team whose families to link next.
    let familiesTeamId: String?
}

nonisolated struct ImportMessageItem: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let author: String?
    let staff: Bool
    let body: String
    let createdAt: Date
}

nonisolated struct ImportProjectItem: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let scope: ImportScopeRef
    let title: String
    let note: String?
    let status: String
    let files: [ImportFileItem]
    let messages: [ImportMessageItem]
}

private func importStatusLabel(_ s: String) -> String {
    switch s {
    case "submitted": tr("With Somos Sports")
    case "in_progress": tr("Somos Sports is working on it")
    case "done": tr("Done")
    default: tr("In progress")
    }
}

// MARK: - List

/// Me → Bring your data: imports for the teams, clubs and leagues you run.
/// Upload from the phone (photos of paper forms, files); check and apply on the web.
struct ImportsView: View {
    @Environment(AppModel.self) private var model
    @State private var data: ImportsResponse?
    @State private var scope: String = ""
    @State private var error: String?
    @State private var opened: ImportRoute?

    var body: some View {
        List {
            Section {
                Text(tr("Moving from another app, a spreadsheet or a notebook? Upload whatever you have. We read rosters, schedules and forms for you to check, and our team handles the rest."))
                    .font(.barlow(.callout)).foregroundStyle(.secondary)
                    .listRowBackground(Color.clear)
            }
            if let d = data {
                if d.scopes.isEmpty {
                    Section {
                        Text(tr("Imports are for the people who run a team, club or league. Start a team on the Me page, or ask your club or league to add you, then come back here."))
                            .font(.barlow(.callout))
                    }
                    .listRowBackground(Theme.card)
                } else {
                    Section {
                        Picker(tr("For"), selection: $scope) {
                            ForEach(d.scopes) { Text($0.name).tag($0.id) }
                        }
                        Button(tr("Start an import"), systemImage: "square.and.arrow.up") { start() }
                            .font(.barlow(.body, .semibold))
                    } header: { SectionHeading(tr("Start an import")) }
                    .listRowBackground(Theme.card)
                }
                if !d.imports.isEmpty {
                    Section {
                        ForEach(d.imports) { i in
                            NavigationLink { ImportDetailView(importId: i.id) } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(i.title).font(.barlow(.body, .semibold))
                                    Text("\(i.scope.name) · \(trn(i.files, "1 file", "{0} files")) · \(importStatusLabel(i.status))")
                                        .font(.barlow(.caption)).foregroundStyle(.secondary)
                                    if i.ready > 0 { Kicker(tr("{0} to review", i.ready), color: Theme.cone, size: 11) }
                                }
                            }
                        }
                    } header: { SectionHeading(tr("Your imports"), count: d.imports.count) }
                    .listRowBackground(Theme.card)
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(18)
        .paper()
        .navigationTitle(tr("Bring your data"))
        .navigationDestination(item: $opened) { ImportDetailView(importId: $0.id) }
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do {
            let d: ImportsResponse = try await model.api.get("/imports")
            data = d
            if scope.isEmpty { scope = d.scopes.first?.id ?? "" }
            error = nil
        } catch { self.error = error.userMessage }
    }

    private func start() {
        let parts = scope.split(separator: ":", maxSplits: 1).map(String.init)
        guard parts.count == 2 else { return }
        Task {
            do {
                let p: ImportProjectItem = try await model.api.send("POST", "/imports", body: ["scopeKind": parts[0], "scopeId": parts[1]])
                await load()
                opened = ImportRoute(id: p.id)
            } catch { self.error = error.userMessage }
        }
    }
}

nonisolated struct ImportRoute: Hashable, Sendable, Identifiable { let id: String }

// MARK: - One import

/// Upload photos and files, leave notes, and send it to the Somos Sports team. Reviewing what
/// we read happens on the web, where there's room for a spreadsheet.
struct ImportDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    let importId: String
    @State private var project: ImportProjectItem?
    @State private var note = ""
    @State private var message = ""
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var pickingPhotos = false
    @State private var pickingFiles = false
    @State private var uploading = 0
    @State private var error: String?

    private var waiting: Int { project?.files.filter { $0.status == "received" || $0.status == "failed" }.count ?? 0 }
    private var toReview: Int { project?.files.filter { $0.status == "ready" }.count ?? 0 }

    var body: some View {
        List {
            if let p = project {
                Section {
                    LabeledContent(tr("For"), value: p.scope.name)
                    LabeledContent(tr("Status"), value: importStatusLabel(p.status))
                }
                .listRowBackground(Theme.card)

                Section {
                    Button(tr("Photos of paper forms or rosters"), systemImage: "camera") { pickingPhotos = true }
                    Button(tr("Files (spreadsheets, PDFs, exports)"), systemImage: "doc.badge.plus") { pickingFiles = true }
                    if uploading > 0 { Label(tr("Uploading {0}…", trn(uploading, "1 file", "{0} files")), systemImage: "arrow.up.circle").foregroundStyle(.secondary) }
                } header: { SectionHeading(tr("Add")) } footer: {
                    Text(tr("We read spreadsheets and calendars straight away. Anything else waits for our team.")).font(.barlow(.footnote))
                }
                .listRowBackground(Theme.card)

                if !p.files.isEmpty {
                    Section {
                        ForEach(p.files) { f in
                            VStack(alignment: .leading, spacing: 3) {
                                HStack {
                                    Text(f.name).font(.barlow(.body, .semibold)).lineLimit(1)
                                    Spacer()
                                    Text(fileStatus(f.status)).font(.barlow(.caption, .bold)).foregroundStyle(f.status == "ready" ? Theme.cone : f.status == "applied" ? Theme.going : .secondary)
                                }
                                if let s = f.appliedSummary { Text(s).font(.barlow(.caption)).foregroundStyle(.secondary) }
                                else if let n = f.note { Text(n).font(.barlow(.caption)).foregroundStyle(.secondary) }
                                if let team = f.familiesTeamId {
                                    NavigationLink { FamiliesView(teamId: team).paper() } label: {
                                        Text(tr("Link families to their accounts")).font(.barlow(.caption, .bold)).foregroundStyle(Theme.cone)
                                    }
                                }
                            }
                            .swipeActions { if f.status != "applied" { Button(tr("Remove"), role: .destructive) { remove(f) } } }
                        }
                        if toReview > 0 {
                            Button(tr("Review and apply on the web"), systemImage: "safari") { openURL(model.webURL("import/\(p.id)")) }
                                .font(.barlow(.body, .semibold))
                        }
                    } header: { SectionHeading(tr("Files"), count: p.files.count) }
                    .listRowBackground(Theme.card)
                }

                Section {
                    TextField(tr("Which app you’re coming from, what matters most, anything to skip…"), text: $note, axis: .vertical)
                        .lineLimit(3...8)
                        .onSubmit { saveNote() }
                    Button(tr("Save notes")) { saveNote() }.disabled(note == (p.note ?? ""))
                } header: { SectionHeading(tr("Notes for our team")) }
                .listRowBackground(Theme.card)

                Section {
                    if waiting > 0 {
                        Text(tr("{0} files are waiting. Our team reads them and either puts them in for you or sends them back here to check.", waiting)).font(.barlow(.callout))
                        Button(tr("Send to the Somos Sports team"), systemImage: "paperplane") { submit() }.font(.barlow(.body, .bold))
                    } else if p.status == "submitted" || p.status == "in_progress" {
                        Text(tr("Our team has your files. You’ll get a notification when there’s something to check.")).font(.barlow(.callout))
                    } else {
                        Text(tr("Nothing is waiting. Files we can’t read show up here to send to us.")).font(.barlow(.callout)).foregroundStyle(.secondary)
                    }
                } header: { SectionHeading(tr("Send the rest to us")) }
                .listRowBackground(Theme.card)

                Section {
                    ForEach(p.messages) { m in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(m.staff ? tr("Somos Sports team") : (m.author ?? "")).font(.barlow(.caption, .bold)).foregroundStyle(m.staff ? Theme.pitch : .secondary)
                            Text(m.body).font(.barlow(.callout))
                        }
                    }
                    HStack {
                        TextField(tr("Write a message"), text: $message)
                        Button(tr("Send")) { send() }.disabled(message.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                } header: { SectionHeading(tr("Messages")) }
                .listRowBackground(Theme.card)
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(18)
        .paper()
        .navigationTitle(project?.title ?? tr("Bring your data"))
        .navigationBarTitleDisplayMode(.inline)
        .photosPicker(isPresented: $pickingPhotos, selection: $photoItems, maxSelectionCount: 20, matching: .images)
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            Task {
                // Photos go up at full readable size (1600 px JPEG), like chat.
                for item in items { if let p = await AttachmentReader.photo(item) { await upload(name: "photo-\(Int(Date.now.timeIntervalSince1970)).jpg", type: "image/jpeg", data: p.data) } }
                photoItems = []
            }
        }
        .fileImporter(isPresented: $pickingFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { return }
            Task { for url in urls { if let f = AttachmentReader.file(url) { await upload(name: f.name, type: "application/octet-stream", data: f.data) } } }
        }
        .task { await load() }
        .refreshable { await load() }
    }

    private func fileStatus(_ s: String) -> String {
        switch s {
        case "reading": tr("Reading…")
        case "ready": tr("Ready to review")
        case "applied": tr("Added")
        case "queued": tr("With Somos Sports")
        default: tr("Waiting")
        }
    }

    private func load() async {
        do {
            let p: ImportProjectItem = try await model.api.get("/imports/\(importId)")
            project = p
            note = p.note ?? ""
            error = nil
        } catch { self.error = error.userMessage }
    }

    private func upload(name: String, type: String, data: Data) async {
        uploading += 1
        defer { uploading -= 1 }
        do {
            project = try await model.api.send("POST", "/imports/\(importId)/files", body: ["name": name, "type": type, "data": data.base64EncodedString()])
            error = nil
        } catch { self.error = "\(name): \(error.userMessage ?? "")" }
    }

    private func saveNote() {
        Task {
            do { project = try await model.api.send("PATCH", "/imports/\(importId)", body: ["note": note]) } catch { self.error = error.userMessage }
        }
    }

    private func remove(_ f: ImportFileItem) {
        Task {
            do { project = try await model.api.send("DELETE", "/imports/files/\(f.id)") } catch { self.error = error.userMessage }
        }
    }

    private func submit() {
        Task {
            do { project = try await model.api.send("POST", "/imports/\(importId)/submit") } catch { self.error = error.userMessage }
        }
    }

    private func send() {
        let body = message.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do {
                project = try await model.api.send("POST", "/imports/\(importId)/messages", body: ["body": body])
                message = ""
            } catch { self.error = error.userMessage }
        }
    }
}
