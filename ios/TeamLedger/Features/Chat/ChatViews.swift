import SwiftUI

struct ChatListView: View {
    @Environment(AppModel.self) private var model
    @State private var channels: [Channel] = []
    @State private var error: String?
    @State private var composing = false
    @State private var path = NavigationPath()

    private var teamGroups: [(String, [Channel])] {
        let teams = channels.filter { $0.kind != .direct }
        let names = teams.compactMap(\.teamName).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
        return names.map { n in (n, teams.filter { $0.teamName == n }) }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                ErrorBanner(message: error).listRowBackground(Color.clear)
                ForEach(teamGroups, id: \.0) { team, items in
                    Section(team) {
                        ForEach(items) { c in NavigationLink(value: c) { ChannelRow(channel: c) } }
                    }
                }
                let direct = channels.filter { $0.kind == .direct }
                if !direct.isEmpty {
                    Section("Direct messages") {
                        ForEach(direct) { c in NavigationLink(value: c) { ChannelRow(channel: c) } }
                    }
                }
            }
            .navigationTitle("Chat")
            .navigationDestination(for: Channel.self) { ConversationView(channel: $0).paper() }
            .onChange(of: model.pendingChannelId, initial: true) { _, id in
                guard let id else { return }
                model.pendingChannelId = nil
                Task {
                    if !channels.contains(where: { $0.id == id }) { await load() }
                    if let c = channels.first(where: { $0.id == id }) { path = NavigationPath([c]) }
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New message", systemImage: "square.and.pencil") { composing = true }
                }
            }
            .task { await load() }
            .refreshable { await load() }
            .onAppear { Task { await load() } }
            .sheet(isPresented: $composing) {
                NewMessageView { channel in
                    Task {
                        await load()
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
            error = nil
        } catch { self.error = error.localizedDescription }
    }
}

struct ChannelRow: View {
    let channel: Channel
    private var symbol: String {
        switch channel.kind {
        case .team: "number"
        case .parents: "figure.2.and.child.holdinghands"
        case .announcements: "megaphone"
        case .direct: "bubble.left"
        }
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol).frame(width: 24).foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(channel.name).font(.body.weight(.semibold)).lineLimit(1)
                    Spacer()
                    if let last = channel.lastMessage {
                        Text(last.createdAt, format: .relative(presentation: .named)).font(.caption2).foregroundStyle(.secondary)
                    }
                }
                Text(channel.lastMessage.map { m in "\(m.senderName.map { "\($0.split(separator: " ").first ?? ""): " } ?? "")\(m.body)" } ?? "No messages yet")
                    .font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                if channel.hasGuardianCopy {
                    Label("Guardian copied", systemImage: "person.2.badge.key").font(.caption2).foregroundStyle(.secondary)
                }
            }
            if channel.unread > 0 {
                Text("\(channel.unread)").font(.caption2.bold()).foregroundStyle(.white)
                    .padding(.horizontal, 7).padding(.vertical, 2).background(.red, in: .capsule)
            }
        }
    }
}

struct ConversationView: View {
    @Environment(AppModel.self) private var model
    let channel: Channel
    @State private var messages: [Message] = []
    @State private var draft = ""
    @State private var error: String?
    @FocusState private var focused: Bool

    private var subtitle: String {
        switch channel.kind {
        case .team: "Everyone on the team, including players 13+"
        case .parents: "Parents, guardians and staff only"
        case .announcements: "Only coaches and managers can post"
        case .direct: channel.members?.map { $0.name.split(separator: " ").first.map(String.init)! + ($0.reason == "guardian_copy" ? " (guardian)" : "") }.joined(separator: ", ") ?? ""
        }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 6) {
                    ForEach(messages) { m in
                        MessageBubble(message: m, mine: m.senderId == model.user?.id)
                            .id(m.id)
                    }
                }
                .padding()
            }
            .defaultScrollAnchor(.bottom)
            .onChange(of: messages.count) {
                if let last = messages.last { withAnimation { proxy.scrollTo(last.id, anchor: .bottom) } }
            }
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 6) {
                ErrorBanner(message: error)
                if channel.canPost {
                    HStack {
                        TextField("Message", text: $draft, axis: .vertical)
                            .lineLimit(1...5)
                            .focused($focused)
                            .padding(.horizontal, 14).padding(.vertical, 9)
                            .glassEffect(.regular, in: .capsule)
                        Button {
                            Task { await send() }
                        } label: {
                            Image(systemName: "arrow.up").font(.body.bold()).frame(width: 36, height: 36)
                        }
                        .buttonStyle(.glassProminent)
                        .clipShape(.circle)
                        .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                } else {
                    Text(channel.kind == .announcements ? "Only coaches and managers post here." : "Messaging isn't available on this account.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .padding(.horizontal).padding(.bottom, 8)
        }
        .navigationTitle(channel.title)
        .navigationSubtitle(subtitle)
        .navigationBarTitleDisplayMode(.inline)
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
            await markRead()
        } catch { self.error = error.localizedDescription }
    }

    private func poll() async {
        let after = messages.last?.seq ?? 0
        guard let new: [Message] = try? await model.api.get("/channels/\(channel.id)/messages?after=\(after)"), !new.isEmpty else { return }
        messages.append(contentsOf: new.filter { m in !messages.contains { $0.id == m.id } })
        await markRead()
    }

    private func markRead() async {
        guard let last = messages.last else { return }
        try? await model.api.send("POST", "/channels/\(channel.id)/read", body: ["seq": JSONValue.int(last.seq)])
    }

    private func send() async {
        let body = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty else { return }
        draft = ""
        do {
            let m: Message = try await model.api.send("POST", "/channels/\(channel.id)/messages", body: ["body": body])
            if !messages.contains(where: { $0.id == m.id }) { messages.append(m) }
            error = nil
        } catch {
            draft = body
            self.error = error.localizedDescription
        }
    }
}

struct MessageBubble: View {
    let message: Message
    let mine: Bool

    var body: some View {
        if message.system {
            Text(message.body)
                .font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
                .padding(8).background(.quaternary.opacity(0.5), in: .rect(cornerRadius: 10))
                .frame(maxWidth: .infinity)
        } else {
            VStack(alignment: mine ? .trailing : .leading, spacing: 2) {
                if !mine, let name = message.senderName {
                    Text(name).font(.caption2.bold()).foregroundStyle(.secondary)
                }
                Text(message.body)
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .foregroundStyle(mine ? .white : .primary)
                    .background(mine ? Color.accentColor : Color(.secondarySystemBackground), in: .rect(cornerRadius: 18))
                Text(message.createdAt, format: .dateTime.hour().minute()).font(.caption2).foregroundStyle(.tertiary)
            }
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
                    Label("This includes a player under 18, so their parents or guardians will be copied automatically.", systemImage: "person.2.badge.key")
                        .font(.footnote).foregroundStyle(Theme.maybe)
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
                                    if c.tier == .teen { Text("Under 18").font(.caption2.bold()).foregroundStyle(Theme.maybe) }
                                }
                                Text(c.relation).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
            .searchable(text: $query, prompt: "People on your teams")
            .navigationTitle("New message")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Start") { Task { await start() } }.disabled(chosen.isEmpty)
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
        } catch { self.error = error.localizedDescription }
    }
}
