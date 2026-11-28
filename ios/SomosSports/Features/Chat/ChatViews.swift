import SwiftUI
import PhotosUI

/// Chat is organised by team. Every team has the same three rooms, each with a different audience,
/// so the list says who is in each room instead of repeating "Announcements / Team chat / Parents".
/// Private messages live on their own tab so they don't get lost under the teams.
struct ChatListView: View {
    @Environment(AppModel.self) private var model
    @State private var channels: [Channel] = []
    @State private var error: String?
    @State private var composing = false
    @State private var path = NavigationPath()
    @State private var showing: Kind = .teams
    @State private var loaded = false

    init() {
        // Last saved list first, so the tab opens instantly and works offline.
        let cached = LocalCache.channels()
        _channels = State(initialValue: cached ?? [])
        _loaded = State(initialValue: cached != nil)
    }

    enum Kind: Hashable { case teams, direct }

    private struct TeamGroup: Identifiable {
        let id: String
        let name: String
        let color: String
        let channels: [Channel]
        var unread: Int { channels.reduce(0) { $0 + $1.unread } }
        var latest: Date { channels.compactMap(\.lastMessage?.createdAt).max() ?? .distantPast }
    }

    /// Teams with unread messages first, then most recent activity.
    private var teamGroups: [TeamGroup] {
        let teamChannels = channels.filter { $0.kind != .direct }
        let ids = teamChannels.compactMap(\.teamId).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
        let groups: [TeamGroup] = ids.map { id in
            let items: [Channel] = teamChannels.filter { $0.teamId == id }.sorted { $0.kind.order < $1.kind.order }
            let color: String = model.teams.first(where: { $0.id == id })?.color ?? "#1D5B3C"
            return TeamGroup(id: id, name: items.first?.teamName ?? tr("Team"), color: color, channels: items)
        }
        return groups.sorted { a, b in
            if (a.unread > 0) != (b.unread > 0) { return a.unread > 0 }
            return a.latest > b.latest
        }
    }

    private var direct: [Channel] {
        channels.filter { $0.kind == .direct }.sorted { ($0.lastMessage?.createdAt ?? .distantPast) > ($1.lastMessage?.createdAt ?? .distantPast) }
    }
    private var directUnread: Int { direct.reduce(0) { $0 + $1.unread } }
    /// "3 TEAMS · 16 NEW".
    private var kicker: String {
        let n = teamGroups.count
        let teams = n == 1 ? tr("1 team") : tr("{0} teams", n)
        let new = teamUnread + directUnread
        return new > 0 ? "\(teams) · \(tr("{0} new", new))" : teams
    }
    /// Your kids on a team, for the coloured tags beside its name.
    private func kids(on teamId: String) -> [Player] {
        guard let team = model.teams.first(where: { $0.id == teamId }) else { return [] }
        return (model.household?.players ?? []).filter { team.myPlayerIds.contains($0.id) }
    }
    private var teamUnread: Int { channels.filter { $0.kind != .direct }.reduce(0) { $0 + $1.unread } }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    PageHeader(tr("Chat"), kicker: kicker) {
                        NavigationLink { ReportsView().paper() } label: { HeaderButtonLabel(symbol: "checkmark.shield") }
                            .buttonStyle(.plain)
                            .accessibilityLabel(tr("Reported messages"))
                        HeaderButton(symbol: "square.and.pencil", label: tr("New private message"), filled: true) { composing = true }
                    }
                    Segments(selection: $showing, options: [(Kind.teams, tr("Teams"), teamUnread), (Kind.direct, tr("Private"), directUnread)])
                    ErrorBanner(message: error)
                    switch showing {
                    case .teams:
                        ForEach(teamGroups) { g in
                            VStack(alignment: .leading, spacing: 10) {
                                TeamHeader(name: g.name, kids: kids(on: g.id), unread: g.unread)
                                CardStack {
                                    ForEach(g.channels) { c in
                                        NavigationLink(value: c) { ChannelRow(channel: c).padding(14) }
                                            .buttonStyle(RowButtonStyle())
                                    }
                                }
                            }
                            .padding(.top, 4)
                        }
                        if loaded && teamGroups.isEmpty && error == nil {
                            ContentUnavailableView(tr("No team rooms yet"), systemImage: "person.3",
                                                   description: Text(tr("Join a team on the Me tab and its chat rooms appear here.")))
                        }
                    case .direct:
                        if !direct.isEmpty {
                            CardStack {
                                ForEach(direct) { c in
                                    NavigationLink(value: c) { ChannelRow(channel: c).padding(14) }
                                        .buttonStyle(RowButtonStyle())
                                }
                            }
                        }
                        Button { composing = true } label: {
                            Label(tr("New private message"), systemImage: "plus")
                                .font(Theme.display(17)).tracking(1.4).textCase(.uppercase)
                                .foregroundStyle(Theme.accentText)
                                .frame(maxWidth: .infinity).padding(.vertical, 16)
                                .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.muted.opacity(0.5), style: StrokeStyle(lineWidth: 1.5, dash: [4, 4])))
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        Text(tr("Messages between you and people on your teams. When a player under 18 is in a conversation, their parents or guardians are always included."))
                            .font(.barlow(.footnote)).foregroundStyle(Theme.muted).padding(.horizontal, 4)
                    }
                }
                .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 24)
            }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: Channel.self) { ConversationView(channel: $0).paper() }
            .onChange(of: model.pendingChannelId, initial: true) { _, id in
                guard let id else { return }
                model.pendingChannelId = nil
                Task {
                    if !channels.contains(where: { $0.id == id }) { await load() }
                    if let c = channels.first(where: { $0.id == id }) {
                        showing = c.kind == .direct ? .direct : .teams
                        path = NavigationPath([c])
                    }
                }
            }
            .task { await load() }
            .refreshable { await load() }
            .onAppear { Task { await load() } }
            .sheet(isPresented: $composing) {
                NewMessageView { channel in
                    Task {
                        await load()
                        showing = .direct
                        path.append(channel)
                    }
                }
            }
        }
    }

    private func load() async {
        do {
            channels = try await model.api.get("/channels")
            model.unreadChat = channels.reduce(0) { $0 + $1.unread }
            LocalCache.saveChannels(channels)
            loaded = true
            error = nil
        } catch {
            // Offline with a saved list: show it without a scary banner.
            if channels.isEmpty { self.error = error.userMessage }
        }
    }
}

/// A team's name in italic caps over its rooms, with your kids on it and how many unread messages it has.
private struct TeamHeader: View {
    let name: String
    let kids: [Player]
    let unread: Int
    var body: some View {
        HStack(spacing: 10) {
            Text(name.uppercased()).font(Theme.heavy(23, relativeTo: .title3)).foregroundStyle(Theme.rule).lineLimit(1).minimumScaleFactor(0.7)
            ForEach(kids) { k in SlantTag(k.firstName, color: Color(hex: k.color)) }
            Spacer(minLength: 8)
            if unread > 0 { Kicker(tr("{0} new", unread), color: Theme.accentText, size: 15) }
        }
        .padding(.horizontal, 2)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

extension ChannelKind {
    var order: Int {
        switch self { case .org: -1; case .announcements: 0; case .team: 1; case .parents: 2; case .direct: 3 }
    }
    var symbol: String {
        switch self {
        case .team: "person.2"
        case .parents: "figure.and.child.holdinghands"
        case .announcements: "megaphone"
        case .direct: "bubble.left"
        case .org: "trophy"
        }
    }
    /// Who is in the room and who can post: the thing the room name alone doesn't tell you.
    var audience: String {
        switch self {
        case .announcements: tr("Coaches post · everyone reads")
        case .team: tr("Players 13+, parents and coaches")
        case .parents: tr("Parents and coaches only")
        case .direct: tr("Private")
        case .org: tr("Coaches and league staff")
        }
    }
    var tint: Color {
        switch self {
        case .announcements: Theme.cone
        case .team: Theme.pitch
        case .parents: Color(light: 0x3B5BA5, dark: 0x8FA8E8)
        case .direct: Theme.pitch
        case .org: Theme.cone
        }
    }
}

struct ChannelRow: View {
    let channel: Channel

    private var preview: String {
        guard let m = channel.lastMessage else { return tr("No messages yet") }
        let who = m.senderName.flatMap { $0.split(separator: " ").first.map(String.init) }
        return who.map { "\($0): \(m.body)" } ?? m.body
    }

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: channel.kind.symbol)
                .font(.system(size: 17))
                .foregroundStyle(channel.kind == .announcements ? Theme.accentText : Theme.rule.opacity(0.8))
                .frame(width: 44, height: 44)
                .background(Theme.raised, in: .rect(cornerRadius: 12))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text(channel.name).font(.barlow(.body, .semibold)).foregroundStyle(Theme.rule).lineLimit(1)
                    Spacer(minLength: 8)
                    if let last = channel.lastMessage {
                        Text(shortAge(last.createdAt))
                            .font(.barlow(.subheadline, channel.unread > 0 ? .bold : .regular))
                            .foregroundStyle(channel.unread > 0 ? Theme.accentText : Theme.muted)
                    }
                }
                if channel.kind == .direct {
                    if channel.hasGuardianCopy {
                        Label(tr("Guardian included"), systemImage: "person.2.badge.key")
                            .font(.barlow(.subheadline, .medium)).foregroundStyle(Theme.maybe)
                    }
                } else {
                    Text(channel.kind.audience).font(.barlow(.subheadline)).foregroundStyle(Theme.muted).lineLimit(1)
                }
                HStack(alignment: .center) {
                    Text(preview)
                        .font(.barlow(.subheadline, channel.unread > 0 ? .semibold : .regular))
                        .foregroundStyle(channel.unread > 0 ? Theme.rule : (channel.lastMessage == nil ? Theme.muted.opacity(0.7) : Theme.muted))
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    if channel.unread > 0 { CountBadge(n: channel.unread) }
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityHint(channel.unread > 0 ? "\(channel.unread) unread" : "")
    }
}

/// Compact age for lists: "now", "5m", "3h", "2d", then the date.
func shortAge(_ date: Date) -> String {
    let s = Date.now.timeIntervalSince(date)
    if s < 60 { return tr("now") }
    if s < 3600 { return tr("{0}m", Int(s / 60)) }
    if s < 86400 { return tr("{0}h", Int(s / 3600)) }
    if s < 7 * 86400 { return tr("{0}d", Int(s / 86400)) }
    return date.formatted(.dateTime.locale(L10n.locale).month(.abbreviated).day())
}

struct ConversationView: View {
    @State private var loadingOlder = false
    @State private var noOlder = false
    @Environment(AppModel.self) private var model
    let channel: Channel
    @State private var messages: [Message]
    @State private var draft = ""
    @State private var error: String?
    @State private var reporting: Message?
    @State private var reason = ""
    @State private var pending: [PendingAttachment] = []
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var pickingPhotos = false
    @State private var pickingFiles = false
    @State private var sending = false
    @State private var opening: Attachment?
    @State private var route: AppLink?
    @FocusState private var focused: Bool

    init(channel: Channel) {
        self.channel = channel
        // The messages saved last time, drawn immediately; new ones arrive on top of them.
        _messages = State(initialValue: LocalCache.messages(channel.id))
    }

    private func save() { LocalCache.saveMessages(channel.id, messages) }

    private func remove(_ m: Message) async {
        do {
            try await model.api.send("DELETE", "/messages/\(m.id)")
            if let i = messages.firstIndex(where: { $0.id == m.id }) {
                messages[i] = Message(id: m.id, seq: m.seq, channelId: m.channelId, senderId: m.senderId, senderName: m.senderName, body: "", system: false, createdAt: m.createdAt, deleted: true)
                save()
            }
        } catch { self.error = error.userMessage }
    }

    private func report() async {
        guard let m = reporting else { return }
        do {
            try await model.api.send("POST", "/messages/\(m.id)/report", body: ["reason": reason])
            reporting = nil
            reason = ""
        } catch { self.error = error.userMessage }
    }

    private var subtitle: String {
        switch channel.kind {
        case .team: tr("Everyone on the team, including players 13+")
        case .parents: tr("Parents, guardians and coaches. No players.")
        case .announcements: tr("Everyone on the team, including players 13+. Coaches and managers post.")
        case .org: tr("Coaches and staff across the organization's leagues")
        case .direct: channel.members?.map { $0.name.split(separator: " ").first.map(String.init)! + ($0.reason == "guardian_copy" ? tr(" (guardian)") : "") }.joined(separator: ", ") ?? ""
        }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 6) {
                    RoomIntro(channel: channel, who: subtitle)
                        .padding(.bottom, 8)
                    // Only the latest 100 load at first; older ones on request.
                    if !noOlder && messages.count >= 100 {
                        Button(loadingOlder ? tr("Loading earlier messages…") : tr("Show earlier messages")) { Task { await older() } }
                            .font(.barlow(.footnote, .semibold)).disabled(loadingOlder)
                    }
                    if let notice = channel.notice {
                        Label(notice, systemImage: "checkmark.shield")
                            .font(.barlow(.footnote)).foregroundStyle(.secondary)
                            .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.card, in: .rect(cornerRadius: 10))
                    }
                    ForEach(Array(messages.enumerated()), id: \.element.id) { i, m in
                        if i == 0 || !Calendar.current.isDate(messages[i - 1].createdAt, inSameDayAs: m.createdAt) {
                            DayDivider(date: m.createdAt)
                        }
                        MessageBubble(message: m, mine: m.senderId == model.user?.id,
                                      continued: i > 0 && messages[i - 1].senderId == m.senderId && !messages[i - 1].system
                                          && m.createdAt.timeIntervalSince(messages[i - 1].createdAt) < 600,
                                      onOpen: { opening = $0 })
                            .id(m.id)
                            .contextMenu {
                                if !m.system && m.deleted != true {
                                    if m.senderId == model.user?.id {
                                        if channel.minors != true { Button(tr("Remove"), systemImage: "trash", role: .destructive) { Task { await remove(m) } } }
                                        else { Text(tr("Messages can't be removed where players under 18 are in the conversation.")) }
                                    } else {
                                        Button(tr("Report"), systemImage: "exclamationmark.bubble") { reporting = m }
                                    }
                                }
                            }
                    }
                }
                .padding()
            }
            .defaultScrollAnchor(.bottom)
            // Stay on the newest message as photos and newly loaded messages change the height.
            .defaultScrollAnchor(.bottom, for: .sizeChanges)
            .onChange(of: messages.count) { old, new in
                guard let last = messages.last else { return }
                // One new message slides in; a whole page (first load) jumps straight there.
                if new - old == 1 { withAnimation { proxy.scrollTo(last.id, anchor: .bottom) } } else { proxy.scrollTo(last.id, anchor: .bottom) }
            }
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 6) {
                ErrorBanner(message: error)
                if channel.canPost {
                    if !pending.isEmpty { PendingStrip(items: $pending) }
                    HStack {
                        Menu {
                            Button(tr("Photos"), systemImage: "photo.on.rectangle") { pickingPhotos = true }
                            Button(tr("Document"), systemImage: "doc") { pickingFiles = true }
                        } label: {
                            Image(systemName: "plus").font(.barlow(.body, .bold)).frame(width: 36, height: 36)
                        }
                        .buttonStyle(.glass)
                        .clipShape(.circle)
                        .accessibilityLabel(tr("Attach a photo or file"))
                        TextField(tr("Message"), text: $draft, axis: .vertical)
                            .lineLimit(1...5)
                            .focused($focused)
                            .padding(.horizontal, 14).padding(.vertical, 9)
                            .glassEffect(.regular, in: .capsule)
                        Button {
                            Task { await send() }
                        } label: {
                            Image(systemName: "arrow.up").font(.barlow(.body, .bold)).frame(width: 36, height: 36)
                        }
                        .buttonStyle(.glassProminent)
                        .clipShape(.circle)
                        .disabled(sending || (draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && pending.isEmpty))
                    }
                } else {
                    Text(channel.kind == .announcements ? tr("Only coaches and managers post here.") : tr("Messaging isn't available on this account."))
                        .font(.barlow(.footnote)).foregroundStyle(.secondary)
                }
            }
            .padding(.horizontal).padding(.bottom, 8)
        }
        .alert(tr("Report this message"), isPresented: Binding(get: { reporting != nil }, set: { if !$0 { reporting = nil } })) {
            TextField(tr("What's wrong?"), text: $reason)
            Button(tr("Report")) { Task { await report() } }
            Button(tr("Cancel"), role: .cancel) { reporting = nil }
        } message: {
            Text(tr("It goes to the people responsible for this conversation: the team's coaches, the league, or a player's parents."))
        }
        .navigationTitle(channel.name)
        .navigationSubtitle(channel.teamName ?? tr("Private"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                NavigationLink { ChannelInfoView(channel: channel) } label: { Image(systemName: "info.circle") }
                    .accessibilityLabel(tr("Chat info"))
            }
        }
        .photosPicker(isPresented: $pickingPhotos, selection: $photoItems, maxSelectionCount: 10, matching: .images)
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            Task {
                for item in items { if let p = await AttachmentReader.photo(item) { pending.append(p) } }
                photoItems = []
            }
        }
        .fileImporter(isPresented: $pickingFiles, allowedContentTypes: AttachmentReader.types, allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { pending += urls.compactMap(AttachmentReader.file) }
        }
        .opensAttachments($opening)
        // Links to an event or team open here; anything else in the browser.
        .environment(\.openURL, OpenURLAction { url in
            if let r = AppLink(url, server: model.serverURL) { if r.isTab { model.open(r) } else { route = r }; return .handled }
            return .systemAction
        })
        .navigationDestination(item: $route) { $0.destination }
        .task {
            await loadInitial()
            // Poll for new messages while the conversation is open. (The web app uses SSE.)
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(3))
                await poll()
            }
        }
    }

    private func loadInitial() async {
        do {
            messages = try await model.api.get("/channels/\(channel.id)/messages?limit=100")
            save()
            await markRead()
        } catch {
            // Offline: the saved messages stay on screen.
            if messages.isEmpty { self.error = error.userMessage }
        }
    }

    private func older() async {
        guard let first = messages.first else { return }
        loadingOlder = true
        defer { loadingOlder = false }
        guard let list: [Message] = try? await model.api.get("/channels/\(channel.id)/messages?before=\(first.seq)&limit=50") else { return }
        if list.count < 50 { noOlder = true }
        messages.insert(contentsOf: list.filter { m in !messages.contains { $0.id == m.id } }, at: 0)
    }

    private func poll() async {
        let after = messages.last?.seq ?? 0
        guard let new: [Message] = try? await model.api.get("/channels/\(channel.id)/messages?after=\(after)"), !new.isEmpty else { return }
        messages.append(contentsOf: new.filter { m in !messages.contains { $0.id == m.id } })
        save()
        await markRead()
    }

    private func markRead() async {
        guard let last = messages.last else { return }
        try? await model.api.send("POST", "/channels/\(channel.id)/read", body: ["seq": JSONValue.int(last.seq)])
    }

    private func send() async {
        let body = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let files = pending
        guard !body.isEmpty || !files.isEmpty, !sending else { return }
        draft = ""
        pending = []
        sending = true
        defer { sending = false }
        do {
            let attachments = JSONValue.array(files.map { .object(["name": .string($0.name), "data": .string($0.data.base64EncodedString())]) })
            let m: Message = try await model.api.send("POST", "/channels/\(channel.id)/messages", body: ["body": JSONValue.string(body), "attachments": attachments])
            // What we just sent is already on the phone; keep it so it shows offline without downloading.
            for (a, f) in zip(m.attachments ?? [], files) { LocalCache.saveFile(a.id, f.data) }
            if !messages.contains(where: { $0.id == m.id }) { messages.append(m) }
            save()
            error = nil
        } catch {
            draft = body
            pending = files
            self.error = error.userMessage
        }
    }
}

/// The first thing in every room: who can read it and who can post, so nobody has to guess.
private struct RoomIntro: View {
    let channel: Channel
    let who: String
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: channel.kind.symbol)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(channel.kind.tint)
                .frame(width: 34, height: 34)
                .background(channel.kind.tint.opacity(0.14), in: .rect(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 3) {
                Kicker(channel.kind == .direct ? tr("Private conversation") : tr("Who's in this room"), color: channel.kind.tint, size: 13)
                Text(who).font(.barlow(.subheadline, .medium))
                if channel.kind != .direct {
                    Text(channel.canPost ? tr("You can post here.") : tr("You can read this room but not post in it."))
                        .font(.barlow(.caption)).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(Theme.card, in: .rect(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.line))
    }
}

private struct DayDivider: View {
    let date: Date
    private var label: String {
        if Calendar.current.isDateInToday(date) { return tr("Today") }
        if Calendar.current.isDateInYesterday(date) { return tr("Yesterday") }
        return date.formatted(.dateTime.locale(L10n.locale).weekday(.wide).month(.abbreviated).day())
    }
    var body: some View {
        HStack(spacing: 10) {
            Rectangle().fill(Theme.line).frame(height: 1)
            Kicker(label, size: 13)
            Rectangle().fill(Theme.line).frame(height: 1)
        }
        .padding(.vertical, 8)
    }
}

struct MessageBubble: View {
    let message: Message
    let mine: Bool
    var continued = false
    var onOpen: (Attachment) -> Void = { _ in }

    var body: some View {
        if message.system {
            Text(message.body)
                .font(.barlow(.footnote, .medium)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                .padding(.horizontal, 12).padding(.vertical, 6)
                .background(Theme.line.opacity(0.5), in: .capsule)
                .frame(maxWidth: .infinity)
        } else {
            VStack(alignment: mine ? .trailing : .leading, spacing: 3) {
                if !mine, !continued, let name = message.senderName {
                    Text(name).font(.barlow(.caption, .bold)).foregroundStyle(.secondary).padding(.leading, 4)
                }
                if message.deleted != true {
                    if !message.photos.isEmpty { MessagePhotos(photos: message.photos, onOpen: onOpen) }
                    ForEach(message.files) { FileChip(file: $0, mine: mine, onOpen: onOpen) }
                }
                if message.deleted == true || !message.body.isEmpty {
                    Text(message.deleted == true ? AttributedString(tr("Message removed")) : linkedText(message.body))
                        .font(.barlow(.body))
                        .italic(message.deleted == true)
                        .tint(mine ? Theme.onFill : Theme.pitch)
                        .padding(.horizontal, 13).padding(.vertical, 9)
                        .foregroundStyle(mine ? Theme.onFill : .primary)
                        .background(mine ? Theme.pitch : Theme.card, in: .rect(cornerRadius: 16))
                        .overlay { if !mine { RoundedRectangle(cornerRadius: 16).stroke(Theme.line) } }
                        .frame(maxWidth: 300, alignment: mine ? .trailing : .leading)
                }
                Text(message.createdAt, format: .dateTime.hour().minute())
                    .font(.barlow(.caption2)).foregroundStyle(.tertiary).padding(.horizontal, 4)
            }
            .padding(.top, continued ? 0 : 6)
            .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        }
    }
}

struct NewMessageView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    var onCreate: (Channel) -> Void
    @State private var contacts: [Contact] = []
    @State private var chosen: Set<String> = []
    @State private var query = ""
    @State private var error: String?

    private var includesMinor: Bool { contacts.contains { chosen.contains($0.id) && $0.tier != .adult } }

    var body: some View {
        NavigationStack {
            List {
                if includesMinor {
                    Label(tr("This includes a player under 18, so their parents or guardians will be copied automatically."), systemImage: "person.2.badge.key")
                        .font(.barlow(.footnote)).foregroundStyle(Theme.maybe)
                }
                ErrorBanner(message: error)
                ForEach(contacts.filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) }) { c in
                    Button {
                        if chosen.contains(c.id) { chosen.remove(c.id) } else { chosen.insert(c.id) }
                    } label: {
                        HStack {
                            Image(systemName: chosen.contains(c.id) ? "checkmark.circle.fill" : "circle").foregroundStyle(.tint)
                            VStack(alignment: .leading) {
                                HStack {
                                    Text(c.name).foregroundStyle(.primary)
                                    if c.tier == .teen { Text(tr("Under 18")).font(.barlow(.caption2, .bold)).foregroundStyle(Theme.maybe) }
                                }
                                Text(c.relation).font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
            .searchable(text: $query, prompt: tr("People on your teams"))
            .navigationTitle(tr("New message"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Start")) { Task { await start() } }.disabled(chosen.isEmpty)
                }
            }
            .task { contacts = (try? await model.api.get("/contacts")) ?? [] }
        }
    }

    private func start() async {
        do {
            let ch: Channel = try await model.api.send("POST", "/channels/direct", body: ["userIds": JSONValue.array(chosen.map { .string($0) })])
            dismiss()
            onCreate(ch)
        } catch { self.error = error.userMessage }
    }
}


/// Reported messages for the people responsible: team staff, organization admins, or a teen's parents.
struct ReportsView: View {
    @Environment(AppModel.self) private var model
    @State private var reports: [MessageReport]?
    @State private var error: String?

    var body: some View {
        List {
            Section {
                ForEach(reports ?? []) { r in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(tr("{0} · reported by {1}", r.channelName, r.reporterName)).font(.barlow(.caption)).foregroundStyle(.secondary)
                        Text("\(r.senderName ?? tr("Someone")): \(r.body)").font(.barlow(.body))
                        Text(tr("Why: {0}", r.reason)).font(.barlow(.callout, .semibold))
                    }
                    .swipeActions { Button(tr("Handled")) { resolve(r) }.tint(Theme.going) }
                }
                if reports?.isEmpty == true { Text(tr("Nothing to review.")).foregroundStyle(.secondary) }
            } footer: {
                Text(tr("Reports reach a team's coaches, an organization's admins, or for a private conversation the parents of any player under 18 in it. Messages where players under 18 are present are never deleted. Swipe to mark one handled.")).font(.barlow(.footnote))
            }
            .listRowBackground(Theme.card)
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(tr("Reported messages"))
        .task { do { reports = try await model.api.get("/reports") } catch { self.error = error.userMessage } }
    }

    private func resolve(_ r: MessageReport) {
        Task {
            do { try await model.api.send("DELETE", "/reports/\(r.id)"); reports?.removeAll { $0.id == r.id } } catch { self.error = error.userMessage }
        }
    }
}
