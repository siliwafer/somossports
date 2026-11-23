import SwiftUI
import PhotosUI
import QuickLook
import UniformTypeIdentifiers

// MARK: - Loading, with an on-device copy

/// Fetches a chat photo or document once and keeps it on the phone, so it shows offline
/// and doesn't flash when a conversation reopens.
@MainActor
enum AttachmentStore {
    static func data(_ a: Attachment, model: AppModel) async throws -> Data {
        if let d = LocalCache.file(a.id) { return d }
        guard let url = model.absolute(a.url) else { throw URLError(.badURL) }
        let (d, response) = try await URLSession.shared.data(from: url)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        LocalCache.saveFile(a.id, d)
        return d
    }

    /// A document as a file with its own name, for Quick Look and sharing.
    static func file(_ a: Attachment, model: AppModel) async throws -> URL {
        let d = try await data(a, model: model)
        let dir = FileManager.default.temporaryDirectory.appending(path: a.id, directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appending(path: a.name)
        try d.write(to: url, options: .atomic)
        return url
    }
}

/// A chat photo, from the phone if it's been seen before.
struct ChatImage: View {
    @Environment(AppModel.self) private var model
    let attachment: Attachment
    var contentMode: ContentMode = .fill
    @State private var image: UIImage?
    @State private var failed = false

    init(attachment: Attachment, contentMode: ContentMode = .fill) {
        self.attachment = attachment
        self.contentMode = contentMode
        // Draw a saved copy straight away instead of a placeholder.
        _image = State(initialValue: LocalCache.file(attachment.id).flatMap(UIImage.init(data:)))
    }

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().aspectRatio(contentMode: contentMode)
            } else {
                Rectangle().fill(Theme.line.opacity(0.6))
                    .overlay { Image(systemName: failed ? "photo.badge.exclamationmark" : "photo").foregroundStyle(.secondary) }
            }
        }
        .task(id: attachment.id) {
            guard image == nil else { return }
            do { image = UIImage(data: try await AttachmentStore.data(attachment, model: model)) } catch { failed = true }
        }
    }
}

/// Photos in a message: one large, or a grid of two columns.
struct MessagePhotos: View {
    let photos: [Attachment]
    var onOpen: (Attachment) -> Void
    var body: some View {
        if photos.count == 1, let p = photos.first {
            Button { onOpen(p) } label: {
                ChatImage(attachment: p).frame(width: 240, height: 200).clipShape(.rect(cornerRadius: 16))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(tr("Photo"))
        } else {
            LazyVGrid(columns: [GridItem(.fixed(118), spacing: 3), GridItem(.fixed(118), spacing: 3)], spacing: 3) {
                ForEach(photos) { p in
                    Button { onOpen(p) } label: { ChatImage(attachment: p).frame(width: 118, height: 118).clipped() }
                        .buttonStyle(.plain)
                        .accessibilityLabel(tr("Photo"))
                }
            }
            .clipShape(.rect(cornerRadius: 16))
        }
    }
}

/// A document in a message: its name and size; tap to open.
struct FileChip: View {
    let file: Attachment
    var mine = false
    var onOpen: (Attachment) -> Void
    var body: some View {
        Button { onOpen(file) } label: {
            HStack(spacing: 10) {
                Image(systemName: fileSymbol(file.name)).font(.title3).foregroundStyle(mine ? Theme.onFill : Theme.pitch)
                VStack(alignment: .leading, spacing: 1) {
                    Text(file.name).font(.barlow(.subheadline, .semibold)).lineLimit(1)
                    Text(ByteCountFormatter.string(fromByteCount: Int64(file.size), countStyle: .file)).font(.barlow(.caption2)).opacity(0.7)
                }
            }
            .foregroundStyle(mine ? Theme.onFill : .primary)
            .padding(.horizontal, 12).padding(.vertical, 9)
            .frame(maxWidth: 260, alignment: .leading)
            .background(mine ? Theme.pitch : Theme.card, in: .rect(cornerRadius: 14))
            .overlay { if !mine { RoundedRectangle(cornerRadius: 14).stroke(Theme.line) } }
        }
        .buttonStyle(.plain)
    }
}

func fileSymbol(_ name: String) -> String {
    switch name.split(separator: ".").last?.lowercased() {
    case "pdf": "doc.richtext"
    case "xls", "xlsx", "numbers", "csv": "tablecells"
    case "ppt", "pptx", "key": "rectangle.on.rectangle"
    case "zip": "doc.zipper"
    default: "doc.text"
    }
}

/// Message text with tappable links.
func linkedText(_ body: String) -> AttributedString {
    var out = AttributedString(body)
    guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return out }
    for match in detector.matches(in: body, range: NSRange(body.startIndex..., in: body)) {
        guard let url = match.url, let r = Range(match.range, in: body),
              let lower = AttributedString.Index(r.lowerBound, within: out), let upper = AttributedString.Index(r.upperBound, within: out) else { continue }
        out[lower..<upper].link = url
        out[lower..<upper].underlineStyle = .single
    }
    return out
}

/// Where a link to a page of this app goes in the app: an event or a team. Nil opens it in the browser.
enum InAppLink: Hashable {
    case event(String), team(String)

    init?(_ url: URL, server: URL) {
        guard url.host() == server.host() else { return nil }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard parts.count >= 2 else { return nil }
        switch parts[0] {
        case "events": self = .event(parts[1])
        case "teams": self = .team(parts[1])
        default: return nil
        }
    }
}

// MARK: - Viewing

/// A photo full screen, with sharing (Save to Photos is in the share sheet).
struct PhotoViewer: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(AppModel.self) private var model
    let photo: Attachment
    @State private var image: UIImage?

    var body: some View {
        NavigationStack {
            ZStack {
                Color.black.ignoresSafeArea()
                ChatImage(attachment: photo, contentMode: .fit)
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Done")) { dismiss() } }
                if let image {
                    ToolbarItem(placement: .primaryAction) {
                        ShareLink(item: Image(uiImage: image), preview: SharePreview(photo.name, image: Image(uiImage: image)))
                    }
                }
            }
            .toolbarBackground(.black, for: .navigationBar)
            .task { image = (try? await AttachmentStore.data(photo, model: model)).flatMap(UIImage.init(data:)) }
        }
    }
}

/// Opens chat documents in Quick Look and photos full screen. Attach to the view that shows them.
struct AttachmentOpener: ViewModifier {
    @Environment(AppModel.self) private var model
    @Binding var opening: Attachment?
    @State private var file: URL?
    @State private var photo: Attachment?
    @State private var error: String?

    func body(content: Content) -> some View {
        content
            .onChange(of: opening) { _, a in
                guard let a else { return }
                opening = nil
                if a.kind == "photo" { photo = a; return }
                Task {
                    do { file = try await AttachmentStore.file(a, model: model) } catch { self.error = error.localizedDescription }
                }
            }
            .quickLookPreview($file)
            .fullScreenCover(item: $photo) { PhotoViewer(photo: $0) }
            .alert(tr("Couldn't open that file"), isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                Button(tr("OK"), role: .cancel) {}
            } message: { Text(error ?? "") }
    }
}

extension View {
    func opensAttachments(_ opening: Binding<Attachment?>) -> some View { modifier(AttachmentOpener(opening: opening)) }
}

// MARK: - Sending

/// A photo or document picked to send, read and ready.
struct PendingAttachment: Identifiable, Hashable {
    let id = UUID()
    let name: String
    let data: Data
    let preview: UIImage?
}

enum AttachmentReader {
    /// Photos are scaled to 1600 px and sent as JPEG.
    static func photo(_ item: PhotosPickerItem) async -> PendingAttachment? {
        guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return nil }
        let scale = min(1, 1600 / max(image.size.width, image.size.height))
        let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        guard let jpeg = resized.jpegData(compressionQuality: 0.82) else { return nil }
        return PendingAttachment(name: "photo.jpg", data: jpeg, preview: resized)
    }

    static func file(_ url: URL) -> PendingAttachment? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else { return nil }
        return PendingAttachment(name: url.lastPathComponent, data: data, preview: nil)
    }

    /// Documents the server accepts.
    static let types: [UTType] = [.pdf, .plainText, .commaSeparatedText, .rtf, .zip, .spreadsheet, .presentation,
                                  UTType(filenameExtension: "doc"), UTType(filenameExtension: "docx"), UTType(filenameExtension: "xls"),
                                  UTType(filenameExtension: "xlsx"), UTType(filenameExtension: "ppt"), UTType(filenameExtension: "pptx"),
                                  UTType(filenameExtension: "pages"), UTType(filenameExtension: "numbers"), UTType(filenameExtension: "key")].compactMap { $0 }
}

/// What's been picked, above the message box, each with a remove button.
struct PendingStrip: View {
    @Binding var items: [PendingAttachment]
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(items) { p in
                    ZStack(alignment: .topTrailing) {
                        Group {
                            if let img = p.preview {
                                Image(uiImage: img).resizable().scaledToFill().frame(width: 64, height: 64).clipShape(.rect(cornerRadius: 10))
                            } else {
                                VStack(spacing: 4) {
                                    Image(systemName: fileSymbol(p.name)).font(.title3).foregroundStyle(Theme.pitch)
                                    Text(p.name).font(.barlow(.caption2)).lineLimit(2).multilineTextAlignment(.center)
                                }
                                .padding(6).frame(width: 96, height: 64).background(Theme.card, in: .rect(cornerRadius: 10))
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.line))
                            }
                        }
                        Button { items.removeAll { $0.id == p.id } } label: {
                            Image(systemName: "xmark.circle.fill").symbolRenderingMode(.palette).foregroundStyle(.white, .black.opacity(0.6))
                        }
                        .offset(x: 6, y: -6)
                        .accessibilityLabel(tr("Remove {0}", p.name))
                    }
                }
            }
            .padding(.top, 6).padding(.horizontal, 4)
        }
    }
}

// MARK: - Info screen

/// Opened from the top corner of a conversation: photos, documents and links people shared, then who's in it.
struct ChannelInfoView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    let channel: Channel
    @State private var info: ChannelInfo?
    @State private var tab: Tab = .photos
    @State private var error: String?
    @State private var opening: Attachment?
    @State private var route: InAppLink?

    enum Tab: Hashable { case photos, files, links }

    var body: some View {
        List {
            Section {
                Picker(tr("Shared"), selection: $tab) {
                    Text(tr("Photos")).tag(Tab.photos)
                    Text(tr("Documents")).tag(Tab.files)
                    Text(tr("Links")).tag(Tab.links)
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                ErrorBanner(message: error).listRowBackground(Color.clear)
            }
            if let info {
                Section {
                    switch tab {
                    case .photos:
                        if info.photos.isEmpty {
                            empty(tr("No photos yet."))
                        } else {
                            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 3), count: 3), spacing: 3) {
                                ForEach(info.photos) { p in
                                    Button { opening = p.attachment } label: {
                                        Color.clear.aspectRatio(1, contentMode: .fit)
                                            .overlay { ChatImage(attachment: p.attachment) }
                                            .clipped()
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel(tr("Photo from {0}", p.senderName ?? ""))
                                }
                            }
                            .listRowInsets(EdgeInsets())
                            .listRowBackground(Color.clear)
                        }
                    case .files:
                        if info.files.isEmpty { empty(tr("No documents yet.")) }
                        ForEach(info.files) { f in
                            Button { opening = f.attachment } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: fileSymbol(f.name)).font(.title3).foregroundStyle(Theme.pitch).frame(width: 30)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(f.name).font(.barlow(.body, .semibold)).lineLimit(1)
                                        Text("\(ByteCountFormatter.string(fromByteCount: Int64(f.size), countStyle: .file)) · \(f.senderName ?? "") · \(f.createdAt.formatted(.dateTime.locale(L10n.locale).month(.abbreviated).day()))")
                                            .font(.barlow(.caption)).foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .foregroundStyle(.primary)
                            .listRowBackground(Theme.card)
                        }
                    case .links:
                        if info.links.isEmpty { empty(tr("No links yet.")) }
                        ForEach(info.links) { l in
                            Button { open(l) } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: l.path == nil ? "link" : "arrow.up.forward.app").font(.title3).foregroundStyle(Theme.pitch).frame(width: 30)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(l.title).font(.barlow(.body, .semibold)).lineLimit(1)
                                        Text(l.path ?? l.url).font(.barlow(.caption)).foregroundStyle(.secondary).lineLimit(1)
                                        Text("\(l.senderName ?? "") · \(l.createdAt.formatted(.dateTime.locale(L10n.locale).month(.abbreviated).day()))").font(.barlow(.caption2)).foregroundStyle(.tertiary)
                                    }
                                }
                            }
                            .foregroundStyle(.primary)
                            .listRowBackground(Theme.card)
                        }
                    }
                }

                Section {
                    ForEach(info.members) { m in
                        HStack(spacing: 12) {
                            Text(m.name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined())
                                .font(.barlow(.caption, .bold)).foregroundStyle(Theme.onFill)
                                .frame(width: 34, height: 34).background(Theme.pitch, in: .circle)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(m.you ? tr("{0} (you)", m.name) : m.name).font(.barlow(.body))
                                if !m.role.isEmpty { Text(m.role).font(.barlow(.caption)).foregroundStyle(.secondary) }
                            }
                        }
                        .listRowBackground(Theme.card)
                    }
                } header: {
                    SectionHeading(tr("Members"), count: info.members.count)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
        }
        .listSectionSpacing(18)
        .paper()
        .navigationTitle(channel.name)
        .navigationSubtitle(channel.teamName ?? tr("Private"))
        .navigationBarTitleDisplayMode(.inline)
        .opensAttachments($opening)
        .navigationDestination(item: $route) { r in
            switch r {
            case .event(let id): EventDetailView(eventId: id).paper()
            case .team(let id): TeamDetailView(teamId: id).paper()
            }
        }
        .task { await load() }
        .refreshable { await load() }
    }

    private func empty(_ text: String) -> some View {
        Text(text).font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card)
    }

    private func open(_ l: ChannelInfo.Link) {
        guard let url = URL(string: l.url) else { return }
        if let r = InAppLink(url, server: model.serverURL) { route = r } else { openURL(url) }
    }

    private func load() async {
        do {
            let i: ChannelInfo = try await model.api.get("/channels/\(channel.id)/info")
            if info == nil { tab = !i.photos.isEmpty ? .photos : !i.files.isEmpty ? .files : !i.links.isEmpty ? .links : .photos }
            info = i
            error = nil
        } catch { self.error = error.localizedDescription }
    }
}
