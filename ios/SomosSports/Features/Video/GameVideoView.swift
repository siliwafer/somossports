import SwiftUI
import AVKit

/// Game video for one event: go live, watch live streams and recordings,
/// coaches' tags and your family's moments, clips to save or post.
struct GameVideoView: View {
    @Environment(AppModel.self) private var model
    let eventId: String
    @State private var video: GameVideo?
    @State private var selectedId: String?
    @State private var player = AVPlayer()
    @State private var playerURL: URL?
    @State private var now: Double = 0
    @State private var editing = false
    @State private var markKind = "moment"
    @State private var markLabel = ""
    @State private var markPlayer = ""
    @State private var cameraStatus = ""
    @State private var busy = false
    @State private var error: String?
    @State private var sharing: URL?
    @State private var posting: Clip?
    @State private var timeObserver: Any?
    @State private var reporting: ReportTarget?

    private var selected: GameStream? {
        guard let v = video else { return nil }
        return v.streams.first { $0.id == selectedId } ?? v.streams.first { $0.status == "live" } ?? v.streams.first { $0.status == "ready" } ?? v.streams.first
    }
    private var myLive: GameStream? { video?.streams.first { $0.mine && $0.status == "live" } }

    var body: some View {
        List {
            GameScoreSection(eventId: eventId, compact: true)
            if let v = video {
                if let mine = myLive {
                    Section {
                        if let whip = mine.ingest?.whipUrl {
                            LiveCameraView(whipUrl: whip) { cameraStatus = $0 }
                                .frame(height: 240)
                                .clipShape(.rect(cornerRadius: 10))
                                .listRowInsets(EdgeInsets())
                        } else if let rtmp = mine.ingest?.rtmpUrl, let key = mine.ingest?.streamKey {
                            Text(tr("Publish from any RTMP camera app:")).font(.barlow(.callout))
                            Text("\(rtmp)/\(key)").font(.system(.caption, design: .monospaced)).textSelection(.enabled)
                        } else {
                            Label(tr("Streaming a test pattern (development server)"), systemImage: "tv").font(.barlow(.callout))
                        }
                        if !cameraStatus.isEmpty { Text(trv(cameraStatus)).font(.barlow(.caption)).foregroundStyle(.secondary) }
                        Button(tr("End stream"), systemImage: "stop.circle.fill", role: .destructive) { act { try await model.api.send("DELETE", "/streams/\(mine.id)") } }
                            .font(.barlow(.body, .bold))
                    } header: {
                        Label(tr("You're live"), systemImage: "dot.radiowaves.left.and.right").foregroundStyle(.red).font(.barlow(.subheadline, .bold))
                    }
                    .listRowBackground(Theme.card)
                } else if v.canGoLive {
                    Section {
                        Text(tr("Everyone on the team can watch while you stream, and it's recorded for families who can't be there."))
                            .font(.barlow(.callout)).foregroundStyle(.secondary)
                        if v.provider == "cloud" {
                            Button(tr("Go live with this camera"), systemImage: "video.fill") { goLive(simulate: false) }
                                .font(.barlow(.body, .bold)).disabled(busy)
                        }
                        if v.provider == "local" {
                            Button(tr("Test pattern (development)"), systemImage: "tv") { goLive(simulate: true) }.disabled(busy)
                            Button(tr("Go live from an RTMP camera app"), systemImage: "video") { goLive(simulate: false) }.disabled(busy)
                        }
                    } header: { SectionHeading(tr("Go live")) }
                    .listRowBackground(Theme.card)
                } else if let reason = v.goLiveReason {
                    Text(reason).font(.barlow(.footnote)).foregroundStyle(.secondary).listRowBackground(Color.clear)
                }

                if v.streams.count > 1 {
                    Picker(tr("Stream"), selection: Binding(get: { selected?.id ?? "" }, set: { selectedId = $0; loadPlayer() })) {
                        ForEach(v.streams) { s in Text("\(s.status == "live" ? "● " : "")\(s.startedBy ?? tr("Stream")) \(s.startedAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))").tag(s.id) }
                    }
                    .listRowBackground(Theme.card)
                }

                if let s = selected {
                    Section {
                        if playerURL != nil {
                            VideoPlayer(player: player)
                                .aspectRatio(16 / 9, contentMode: .fit)
                                .listRowInsets(EdgeInsets())
                        } else {
                            Text(s.status == "processing" ? tr("The recording is being processed. It'll be ready in a few minutes.") : tr("Waiting for video…"))
                                .font(.barlow(.callout)).foregroundStyle(.secondary)
                        }
                        HStack {
                            Text(s.status == "live" ? tr("Live · {0}", s.startedBy ?? "") : tr("Recorded by {0} · {1}", s.startedBy ?? tr("a parent"), fmt(s.durationSeconds ?? 0)))
                                .font(.barlow(.caption)).foregroundStyle(.secondary)
                            Spacer()
                            if !s.mine && (s.status == "live" || s.status == "ready") {
                                Button(tr("Report"), systemImage: "flag") {
                                    reporting = ReportTarget(kind: "stream", targetId: s.id, name: s.status == "live" ? tr("this live stream") : tr("this game video"))
                                }
                                .font(.barlow(.caption)).foregroundStyle(.secondary).buttonStyle(.borderless)
                            }
                        }
                    }
                    .listRowBackground(Theme.card)

                    if s.status == "ready" {
                        Section {
                            ForEach(s.markers) { m in
                                HStack {
                                    Button(fmt(m.atSeconds)) { seek(max(0, m.atSeconds - 5)) }.font(.barlow(.subheadline, .bold)).monospacedDigit().buttonStyle(.borderless)
                                    Kicker(m.kind == "moment" ? tr("Family") : m.kind, color: m.visibility == "family" ? Theme.pitch : Theme.cone, size: 12)
                                    Text([m.label, m.playerName].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.callout)).lineLimit(2)
                                    Spacer()
                                }
                                .swipeActions {
                                    if m.mine || (v.canTag && m.visibility == "team") {
                                        Button(tr("Remove"), role: .destructive) { act { try await model.api.send("DELETE", "/markers/\(m.id)") } }
                                    }
                                }
                            }
                            Picker(tr("Kind"), selection: $markKind) {
                                Text(tr("My family's moment")).tag("moment")
                                if v.canTag { ForEach(["score", "save", "penalty", "foul", "substitution", "highlight", "note"], id: \.self) { Text(tr("{0} (team)", trv($0))).tag($0) } }
                            }
                            Picker(tr("Player"), selection: $markPlayer) {
                                Text(tr("No player")).tag("")
                                ForEach(v.players.filter { v.canTag || $0.mine }) { Text($0.firstName).tag($0.id) }
                            }
                            TextField(tr("What happened?"), text: $markLabel)
                            Button(tr("Mark at {0}", fmt(now)), systemImage: "flag.fill") {
                                act {
                                    try await model.api.send("POST", "/streams/\(s.id)/markers", body: ["atSeconds": .int(Int(now)), "kind": .string(markKind), "label": .opt(markLabel), "playerId": .opt(markPlayer)] as JSONBody)
                                    markLabel = ""
                                }
                            }
                        } header: {
                            SectionHeading(tr("Moments"), count: s.markers.count)
                        } footer: {
                            Text(tr("Coaches tag the game for everyone. Your family's moments are only for your family.")).font(.barlow(.footnote))
                        }
                        .listRowBackground(Theme.card)

                        Section {
                            if s.playbackUrl != nil {
                                Button(tr("Make a clip"), systemImage: "scissors") {
                                    player.pause()
                                    editing = true
                                }
                                .font(.barlow(.body, .bold))
                            }
                            ForEach(s.clips) { c in ClipRow(clip: c, onPlay: { play(c) }, onSave: { save(c) }, onPost: { posting = c }) }
                        } header: {
                            SectionHeading(tr("Clips"), count: s.clips.count)
                        }
                        .listRowBackground(Theme.card)
                    }
                } else if !v.canGoLive {
                    ContentUnavailableView(tr("No video yet"), systemImage: "video.slash", description: Text(tr("No one has streamed this game.")))
                        .listRowBackground(Color.clear)
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(16)
        .navigationTitle(tr("Game video"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load(); while !Task.isCancelled { try? await Task.sleep(for: .seconds(5)); if needsRefresh { await load() } } }
        .onAppear { timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 2), queue: .main) { t in MainActor.assumeIsolated { now = t.seconds.isFinite ? t.seconds : 0 } } }
        .onDisappear { player.pause(); if let o = timeObserver { player.removeTimeObserver(o) } }
        .sheet(item: Binding(get: { sharing.map(IdentifiedURL.init) }, set: { sharing = $0?.url })) { ShareSheet(items: [$0.url]) }
        .sheet(item: $posting) { c in PostClipView(clip: c) }
        .sheet(item: $reporting) { ReportSheet(target: $0) }
        .fullScreenCover(isPresented: $editing) {
            if let s = selected, let path = s.playbackUrl, let url = model.absolute(path) {
                ClipEditorView(url: url, duration: s.durationSeconds ?? 0, markers: s.markers, startAt: now) { start, end, title in
                    try await model.api.send("POST", "/streams/\(s.id)/clips", body: ["startSeconds": .double(start), "endSeconds": .double(end), "title": .opt(title)] as JSONBody)
                    await load()
                }
            }
        }
    }

    private var needsRefresh: Bool { video?.streams.contains { $0.status == "live" || $0.status == "processing" || $0.clips.contains { $0.status == "pending" } } ?? false }

    private func fmt(_ s: Double) -> String { String(format: "%d:%02d", Int(s) / 60, Int(s) % 60) }

    private func load() async {
        do {
            let v: GameVideo = try await model.api.get("/events/\(eventId)/video")
            let before = selected?.playbackUrl?.split(separator: "?").first
            video = v
            // Stay on the stream being watched when it ends, rather than jumping to another.
            if selectedId == nil { selectedId = selected?.id }
            if selected?.playbackUrl?.split(separator: "?").first != before || playerURL == nil { loadPlayer() }
        } catch { self.error = error.userMessage }
    }

    private func loadPlayer() {
        guard let path = selected?.playbackUrl, let url = model.absolute(path) else { playerURL = nil; return }
        // The same video with a fresh access token isn't a new video: don't restart it.
        if url.path == playerURL?.path { return }
        playerURL = url
        player.replaceCurrentItem(with: AVPlayerItem(url: url))
        if selected?.status == "live" { player.play() }
    }

    private func seek(_ t: Double) {
        player.seek(to: CMTime(seconds: t, preferredTimescale: 600))
        player.play()
    }

    private func play(_ c: Clip) {
        guard let path = c.playbackUrl, let url = model.absolute(path) else { return }
        playerURL = url
        player.replaceCurrentItem(with: AVPlayerItem(url: url))
        player.play()
    }

    private func save(_ c: Clip) {
        Task {
            do { sharing = try await model.downloadClip(c) } catch { self.error = error.userMessage }
        }
    }

    private func goLive(simulate: Bool) {
        Task {
            busy = true
            defer { busy = false }
            if !simulate, video?.provider == "cloud", !(await CapturePermission.request()) {
                error = tr("Allow camera and microphone in Settings to go live.")
                return
            }
            do {
                let s: GameStream = try await model.api.send("POST", "/events/\(eventId)/streams", body: ["simulate": .bool(simulate)] as JSONBody)
                selectedId = s.id
                await load()
            } catch { self.error = error.userMessage }
        }
    }

    private func act(_ op: @escaping () async throws -> Void) {
        Task {
            busy = true
            defer { busy = false }
            do { try await op(); error = nil; await load() } catch { self.error = error.userMessage }
        }
    }
}

struct ClipRow: View {
    let clip: Clip
    let onPlay: () -> Void
    let onSave: () -> Void
    let onPost: () -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(clip.title ?? tr("Clip")).font(.barlow(.body, .semibold))
                Text(String(format: "%d:%02d–%d:%02d", Int(clip.startSeconds) / 60, Int(clip.startSeconds) % 60, Int(clip.endSeconds) / 60, Int(clip.endSeconds) % 60))
                    .font(.barlow(.caption)).foregroundStyle(.secondary)
                Spacer()
                if clip.status == "pending" { Kicker(tr("Cutting…"), color: Theme.maybe, size: 11) }
                if clip.status == "failed" { Kicker(tr("Failed"), color: Theme.out, size: 11) }
            }
            if clip.status == "ready" {
                HStack {
                    Button(tr("Play"), systemImage: "play.fill", action: onPlay)
                    Button(tr("Save"), systemImage: "square.and.arrow.down", action: onSave)
                    Button(tr("Post"), systemImage: "person.crop.square", action: onPost)
                }
                .buttonStyle(.bordered).font(.barlow(.caption, .bold))
            }
        }
    }
}

struct PostClipView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let clip: Clip
    @State private var caption = ""
    @State private var visibility = "family"
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                TextField(tr("Caption"), text: $caption, axis: .vertical)
                Picker(tr("Who can see it"), selection: $visibility) {
                    Text(tr("My family")).tag("family")
                    if model.user?.tier == .adult { Text(tr("Public")).tag("public") }
                }
                .pickerStyle(.segmented)
                Section(footer: Text(tr("Public posts can be seen by anyone on Somos Sports. Only adults can post publicly."))) {}
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle(tr("Post to profile"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Post")) {
                        Task {
                            do {
                                try await model.api.send("POST", "/posts", body: ["clipId": .string(clip.id), "caption": .opt(caption), "visibility": .string(visibility)] as JSONBody)
                                dismiss()
                            } catch { self.error = error.userMessage }
                        }
                    }
                }
            }
        }
    }
}

struct IdentifiedURL: Identifiable { let url: URL; var id: String { url.absoluteString } }

/// The system share sheet: Save Video, AirDrop, Messages…
struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

/// Someone's posted clips.
struct ProfileView: View {
    @Environment(AppModel.self) private var model
    let userId: String
    @State private var profile: Profile?
    @State private var player: AVPlayer?
    @State private var sharing: URL?
    @State private var error: String?
    @State private var reporting: ReportTarget?

    var body: some View {
        List {
            if let p = profile {
                Section {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(p.name).font(Theme.display(26, relativeTo: .title2))
                        Text([p.householdName.map(familyName), p.isRef ? tr("Referee") : nil].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.subheadline)).foregroundStyle(.secondary)
                    }
                }
                .listRowBackground(Theme.card)
                if let player {
                    VideoPlayer(player: player).aspectRatio(16 / 9, contentMode: .fit).listRowInsets(EdgeInsets())
                }
                ForEach(p.posts) { post in
                    Section {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(post.eventTitle).font(.barlow(.caption)).foregroundStyle(.secondary)
                                Spacer()
                                Kicker(post.visibility == "public" ? tr("Public") : tr("Family"), color: post.visibility == "public" ? Theme.cone : Theme.pitch, size: 11)
                            }
                            if let c = post.caption { Text(c).font(.barlow(.body)) }
                            HStack {
                                Button(tr("Play"), systemImage: "play.fill") {
                                    if let path = post.clip.playbackUrl, let url = model.absolute(path) { player = AVPlayer(url: url); player?.play() }
                                }
                                Button(tr("Save"), systemImage: "square.and.arrow.down") {
                                    Task { do { sharing = try await model.downloadClip(post.clip) } catch { self.error = error.userMessage } }
                                }
                                postActions(post)
                            }
                            .buttonStyle(.bordered).font(.barlow(.caption, .bold))
                        }
                    }
                    .listRowBackground(Theme.card)
                }
                if p.posts.isEmpty {
                    ContentUnavailableView(tr("No clips posted yet"), systemImage: "film", description: Text(tr("Make a clip from a game video and post it here.")))
                        .listRowBackground(Color.clear)
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .paper()
        .navigationTitle(profile?.name ?? tr("Profile"))
        .navigationBarTitleDisplayMode(.inline)
        .reportMenu(profile.flatMap { $0.userId == model.user?.id ? nil : ReportTarget(kind: "user", targetId: $0.userId, name: $0.name) })
        .sheet(item: $reporting) { ReportSheet(target: $0) }
        .task { await load() }
        .sheet(item: Binding(get: { sharing.map(IdentifiedURL.init) }, set: { sharing = $0?.url })) { ShareSheet(items: [$0.url]) }
    }

    /// The poster changes who sees it or removes it; a coach of the team can take it down.
    @ViewBuilder private func postActions(_ post: ProfilePost) -> some View {
        if post.mine {
            Button(post.visibility == "public" ? tr("Family only") : tr("Make public")) { toggleVisibility(post) }
            Button(tr("Remove"), role: .destructive) { remove(post) }
        } else {
            if post.canRemove == true { Button(tr("Take down"), role: .destructive) { remove(post) } }
            Button(tr("Report"), systemImage: "flag") { reporting = ReportTarget(kind: "post", targetId: post.id) }
        }
    }
    private func toggleVisibility(_ post: ProfilePost) {
        let to = post.visibility == "public" ? "family" : "public"
        act { try await model.api.send("PATCH", "/posts/\(post.id)", body: ["visibility": .string(to)] as JSONBody) }
    }
    private func remove(_ post: ProfilePost) {
        act { try await model.api.send("DELETE", "/posts/\(post.id)") }
    }

    private func load() async {
        do { profile = try await model.api.get("/profiles/\(userId)") } catch { self.error = error.userMessage }
    }
    private func act(_ op: @escaping () async throws -> Void) {
        Task { do { try await op(); await load() } catch { self.error = error.userMessage } }
    }
}
