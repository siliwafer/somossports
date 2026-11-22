import SwiftUI
import AVKit

/// Full-screen clip trimmer: the video on top, a scrollable timeline below
/// with start and end handles to drag, and a check mark to make the clip.
struct ClipEditorView: View {
    let url: URL
    let duration: Double
    let markers: [StreamMarker]
    let startAt: Double
    let onSave: (_ start: Double, _ end: Double, _ title: String?) async throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var player = AVPlayer()
    @State private var start: Double = 0
    @State private var end: Double = 15
    @State private var now: Double = 0
    @State private var playing = false
    @State private var pps: Double = 10
    @State private var viewWidth: Double = 360
    @State private var scroll = ScrollPosition(x: 0)
    @State private var scrollX: Double = 0
    @State private var title = ""
    @State private var saving = false
    @State private var error: String?
    @State private var observer: Any?
    @State private var grabOffset: Double?

    private let maxLen: Double = 180
    private let minLen: Double = 1
    private let pad: Double = 28
    private let clipColor = Color(red: 0.98, green: 0.80, blue: 0.08)

    private var len: Double { end - start }
    private var minPps: Double { (viewWidth - 2 * pad) / max(duration, 1) }
    private var maxPps: Double { 80 }
    private var trackWidth: Double { max(viewWidth - 2 * pad, duration * pps) }
    private var step: Double { [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].first { $0 * pps >= 64 } ?? 3600 }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                VideoPlayer(player: player)
                    .disabled(true)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.black)
                readout
                timeline
                VStack(alignment: .leading, spacing: 8) {
                    if let error { Text(error).font(.barlow(.footnote)).foregroundStyle(.red) }
                    TextField(tr("Name this clip (optional)"), text: $title)
                        .textFieldStyle(.roundedBorder)
                    Text(tr("Drag the yellow handles to set the start and end, or drag the middle to move the whole clip. Tap a dot to clip around a moment. Clips can be up to 3 minutes."))
                        .font(.barlow(.caption))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
            }
            .background(Color(red: 0.04, green: 0.05, blue: 0.05))
            .navigationTitle(tr("New clip"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(tr("Cancel"), systemImage: "xmark") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Make clip"), systemImage: "checkmark") { save() }
                        .buttonStyle(.borderedProminent)
                        .tint(clipColor)
                        .foregroundStyle(.black)
                        .disabled(saving || len < minLen)
                }
            }
        }
        .preferredColorScheme(.dark)
        .onAppear(perform: setUp)
        .onDisappear {
            player.pause()
            if let observer { player.removeTimeObserver(observer) }
        }
    }

    // MARK: - Readout

    private var readout: some View {
        HStack(spacing: 8) {
            Button { togglePlay() } label: {
                Image(systemName: playing ? "pause.fill" : "play.fill")
                    .frame(width: 40, height: 40)
                    .background(Circle().fill(.white))
                    .foregroundStyle(.black)
            }
            .accessibilityLabel(playing ? tr("Pause") : tr("Play clip"))
            HStack(spacing: 2) {
                nudge(tr("Start earlier"), "chevron.left") { move(start: start - 1) }
                Text(fmt(start))
                nudge(tr("Start later"), "chevron.right") { move(start: start + 1) }
                Text("–").foregroundStyle(.secondary)
                nudge(tr("End earlier"), "chevron.left") { move(end: end - 1) }
                Text(fmt(end))
                nudge(tr("End later"), "chevron.right") { move(end: end + 1) }
            }
            .font(.barlow(.body, .bold).monospacedDigit())
            .lineLimit(1)
            .fixedSize()
            Spacer(minLength: 4)
            Text("\(Int(len.rounded()))s")
                .font(.barlow(.body, .bold).monospacedDigit())
                .foregroundStyle(len >= maxLen ? .orange : clipColor)
            HStack(spacing: 6) {
                zoomButton(tr("Zoom out"), "minus", disabled: pps <= minPps + 0.01) { zoom(1 / 1.6) }
                zoomButton(tr("Zoom in"), "plus", disabled: pps >= maxPps) { zoom(1.6) }
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 12)
        .padding(.bottom, 6)
    }

    private func nudge(_ label: String, _ icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: icon).font(.caption2.bold()).frame(width: 18, height: 30) }
            .foregroundStyle(.secondary)
            .accessibilityLabel(label)
    }

    private func zoomButton(_ label: String, _ icon: String, disabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).frame(width: 32, height: 32).background(RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(0.1)))
        }
        .foregroundStyle(.white)
        .disabled(disabled)
        .accessibilityLabel(label)
    }

    // MARK: - Timeline

    private var timeline: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            ZStack(alignment: .topLeading) {
                // Time labels
                ForEach(Array(stride(from: 0.0, through: duration, by: step)), id: \.self) { t in
                    VStack(alignment: .leading, spacing: 0) {
                        Rectangle().fill(Color.white.opacity(0.2)).frame(width: 1, height: 16)
                    }
                    .overlay(alignment: .topLeading) {
                        Text(fmt(t)).font(.system(size: 10).monospacedDigit()).foregroundStyle(.secondary).fixedSize().offset(x: 4)
                    }
                    .offset(x: x(t))
                }
                // The lane
                RoundedRectangle(cornerRadius: 6)
                    .fill(Color.white.opacity(0.14))
                    .frame(width: trackWidth, height: 64)
                    .offset(x: pad, y: 30)
                    .onTapGesture(coordinateSpace: .named("track")) { p in seek(time(at: p.x)) }
                // Outside the clip is dimmed
                Rectangle().fill(.black.opacity(0.55)).frame(width: max(0, start * pps), height: 64).offset(x: pad, y: 30).allowsHitTesting(false)
                Rectangle().fill(.black.opacity(0.55)).frame(width: max(0, (duration - end) * pps), height: 64).offset(x: x(end), y: 30).allowsHitTesting(false)
                // The clip: drag the middle to move it
                Color.clear
                    .frame(width: max(1, len * pps), height: 64)
                    .overlay(alignment: .top) { Rectangle().fill(clipColor).frame(height: 4) }
                    .overlay(alignment: .bottom) { Rectangle().fill(clipColor).frame(height: 4) }
                    .contentShape(Rectangle())
                    .offset(x: x(start), y: 30)
                    .highPriorityGesture(rangeDrag)
                // Moments
                ForEach(markers) { m in
                    Circle()
                        .fill(m.visibility == "family" ? Color.green : Color.orange)
                        .frame(width: 12, height: 12)
                        .overlay(Circle().stroke(.black, lineWidth: 2))
                        .frame(width: 30, height: 30)
                        .contentShape(Rectangle())
                        .offset(x: x(m.atSeconds) - 15, y: 11)
                        .onTapGesture { around(m) }
                        .accessibilityLabel(tr("Clip around {0} at {1}", m.label ?? m.kind, fmt(m.atSeconds)))
                }
                handle(isStart: true)
                handle(isStart: false)
                // Playhead
                Rectangle().fill(.white).frame(width: 2, height: 80).offset(x: x(now) - 1, y: 22).shadow(radius: 2).allowsHitTesting(false)
            }
            .frame(width: trackWidth + 2 * pad, height: 108, alignment: .topLeading)
            .coordinateSpace(.named("track"))
        }
        .scrollPosition($scroll)
        .onScrollGeometryChange(for: Double.self) { $0.contentOffset.x } action: { _, x in scrollX = x }
        .onGeometryChange(for: Double.self) { $0.size.width } action: { viewWidth = $0 }
        .frame(height: 108)
    }

    private func handle(isStart: Bool) -> some View {
        UnevenRoundedRectangle(
            topLeadingRadius: isStart ? 8 : 0, bottomLeadingRadius: isStart ? 8 : 0,
            bottomTrailingRadius: isStart ? 0 : 8, topTrailingRadius: isStart ? 0 : 8
        )
        .fill(clipColor)
        .overlay(Capsule().fill(.black.opacity(0.45)).frame(width: 3, height: 24))
        .frame(width: 22, height: 72)
        .frame(width: 44, height: 72) // a bigger target for thumbs
        .contentShape(Rectangle())
        .offset(x: isStart ? x(start) - 22 - 11 : x(end) - 11, y: 26)
        .highPriorityGesture(
            DragGesture(minimumDistance: 0, coordinateSpace: .named("track"))
                .onChanged { g in
                    player.pause()
                    autoScroll(g.location.x)
                    if isStart { move(start: time(at: g.location.x)) } else { move(end: time(at: g.location.x)) }
                }
        )
        .accessibilityElement()
        .accessibilityLabel(isStart ? tr("Clip start") : tr("Clip end"))
        .accessibilityValue(fmt(isStart ? start : end))
        .accessibilityAdjustableAction { dir in
            let by: Double = dir == .increment ? 1 : -1
            if isStart { move(start: start + by) } else { move(end: end + by) }
        }
    }

    private var rangeDrag: some Gesture {
        DragGesture(minimumDistance: 2, coordinateSpace: .named("track"))
            .onChanged { g in
                player.pause()
                let t = time(at: g.location.x)
                if grabOffset == nil { grabOffset = time(at: g.startLocation.x) - start }
                let length = len
                let s = min(max(0, (t - (grabOffset ?? 0)) * 10).rounded() / 10, duration - length)
                start = max(0, s)
                end = start + length
                seek(start)
                autoScroll(g.location.x)
            }
            .onEnded { _ in grabOffset = nil }
    }

    // MARK: - Actions

    private func x(_ t: Double) -> Double { pad + t * pps }
    private func time(at x: Double) -> Double { min(duration, max(0, ((x - pad) / pps * 10).rounded() / 10)) }

    private func move(start s: Double) {
        start = max(0, max(end - maxLen, min(s, end - minLen)))
        seek(start)
    }

    private func move(end e: Double) {
        end = min(duration, min(start + maxLen, max(e, start + minLen)))
        seek(end)
    }

    /// Keep the timeline moving while a handle is held near either edge.
    private func autoScroll(_ contentX: Double) {
        let visible = contentX - scrollX
        let maxX = trackWidth + 2 * pad - viewWidth
        if visible < 36 { scroll.scrollTo(x: max(0, scrollX - 12)) }
        else if visible > viewWidth - 36 { scroll.scrollTo(x: min(maxX, scrollX + 12)) }
    }

    private func around(_ m: StreamMarker) {
        start = max(0, m.atSeconds - 5)
        end = min(duration, start + 15)
        center(on: (start + end) / 2)
        seek(start)
    }

    private func zoom(_ factor: Double) {
        let mid = (scrollX + viewWidth / 2 - pad) / pps
        pps = min(maxPps, max(minPps, pps * factor))
        center(on: mid)
    }

    private func center(on t: Double) {
        scroll.scrollTo(x: max(0, x(t) - viewWidth / 2))
    }

    private func seek(_ t: Double, play: Bool = false) {
        now = t
        player.seek(to: CMTime(seconds: t, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: CMTime(value: 1, timescale: 10))
        if play { player.play() } else { player.pause() }
        playing = play
    }

    private func togglePlay() {
        if playing { player.pause(); playing = false; return }
        seek(now >= start && now < end - 0.3 ? now : start, play: true)
    }

    private func setUp() {
        player.replaceCurrentItem(with: AVPlayerItem(url: url))
        start = max(0, min(startAt.rounded(.down) - 5, duration - 15))
        end = min(duration, start + 15)
        pps = min(maxPps, max(minPps, viewWidth / 40))
        seek(start)
        observer = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 20), queue: .main) { t in
            MainActor.assumeIsolated {
                guard playing, t.seconds.isFinite else { return }
                now = t.seconds
                // Preview loops inside the clip.
                if now >= end { seek(start, play: true) }
            }
        }
        Task { try? await Task.sleep(for: .milliseconds(100)); center(on: (start + end) / 2) }
    }

    private func save() {
        saving = true
        error = nil
        Task {
            do {
                try await onSave((start * 10).rounded(.down) / 10, (end * 10).rounded(.up) / 10, title.trimmingCharacters(in: .whitespaces).isEmpty ? nil : title)
                dismiss()
            } catch {
                self.error = error.localizedDescription
                saving = false
            }
        }
    }

    private func fmt(_ s: Double) -> String {
        let t = Int(s)
        return t >= 3600 ? String(format: "%d:%02d:%02d", t / 3600, t / 60 % 60, t % 60) : String(format: "%d:%02d", t / 60, t % 60)
    }
}
