import SwiftUI
import VisionKit

/// Me → Scan tickets: your organizations' events to check tickets in for.
struct ScanEventsView: View {
    @Environment(AppModel.self) private var model
    @State private var events: [ScanEvent] = []
    @State private var loaded = false
    @State private var error: String?

    var body: some View {
        List {
            Section {
                ForEach(events) { e in
                    NavigationLink { ScanTicketsView(eventId: e.id, title: e.title).paper() } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Kicker(e.orgName, color: Theme.cone, size: 10)
                            Text(e.title).font(.barlow(.body, .semibold))
                            Text("\(e.startsAt.formatted(date: .abbreviated, time: .shortened)) · \(e.venueName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                            Text(tr("{0} of {1} in", e.checkedIn.formatted(), e.sold.formatted())).font(.barlow(.caption, .semibold))
                        }
                    }
                }
                if loaded && events.isEmpty { Text(tr("No events to scan for. Ticket staff and scanners see their organization’s events here.")).foregroundStyle(.secondary) }
            }
            .listRowBackground(Theme.card)
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(tr("Scan tickets"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do { events = try await model.api.get("/me/scan-events"); error = nil } catch { self.error = error.userMessage }
        loaded = true
    }
}

/// The gate: point the camera at tickets (or type the code under the QR code). Green lets them in; red says why not.
struct ScanTicketsView: View {
    @Environment(AppModel.self) private var model
    let eventId: String
    let title: String
    @AppStorage("tl.gate") private var gate = ""
    /// entry (people) or parking (cars).
    @AppStorage("tl.scanMode") private var mode = "entry"
    @State private var result: ScanResult?
    @State private var log: ScanLog?
    @State private var typed = ""
    @State private var error: String?
    @State private var busy = false
    @State private var last: (String, Date) = ("", .distantPast)
    @State private var clearTask: Task<Void, Never>?
    @State private var reader: NFCTicketReader?

    private var cameraReady: Bool { DataScannerViewController.isSupported && DataScannerViewController.isAvailable }

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                if cameraReady {
                    QRScannerView { code in Task { await scan(code) } }
                } else {
                    VStack(spacing: 8) {
                        Image(systemName: "qrcode.viewfinder").font(.system(size: 44))
                        Text(tr("The camera can’t scan on this device. Type the code under the QR code.")).font(.barlow(.callout)).multilineTextAlignment(.center)
                    }
                    .foregroundStyle(.secondary).padding()
                    .frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.card)
                }
                if let r = result { resultCard(r).transition(.opacity).onTapGesture { result = nil } }
            }
            .frame(maxHeight: 380)
            .animation(.easeOut(duration: 0.15), value: result)

            List {
                Section {
                    Picker(tr("What you’re scanning"), selection: $mode) {
                        Text(tr("Entry")).tag("entry")
                        Text(tr("Parking")).tag("parking")
                    }
                    .pickerStyle(.segmented)
                    .onChange(of: mode) { result = nil; last = ("", .distantPast); Task { await refresh() } }
                    HStack {
                        VStack(alignment: .leading) {
                            Text("\(log?.checkedIn ?? 0)").font(Theme.display(30, relativeTo: .title))
                            Text(mode == "parking" ? tr("of {0} cars in", (log?.sold ?? 0).formatted()) : tr("of {0} in", (log?.sold ?? 0).formatted())).font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                        Spacer()
                        TextField(tr("Gate (optional)"), text: $gate).multilineTextAlignment(.trailing).frame(maxWidth: 160)
                    }
                    if NFCTicketReader.isAvailable {
                        Button { startTap() } label: { Label(tr("Tap a phone or wristband"), systemImage: "wave.3.right") }
                    }
                    HStack {
                        TextField(tr("Code under the QR code, e.g. 4AFEAB90"), text: $typed)
                            .textInputAutocapitalization(.characters).autocorrectionDisabled()
                            .onSubmit { submitTyped() }
                        Button(tr("Check in")) { submitTyped() }.disabled(typed.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                    }
                    ErrorBanner(message: error)
                }
                .listRowBackground(Theme.card)
                Section {
                    ForEach(log?.scans ?? []) { s in
                        HStack(alignment: .firstTextBaseline) {
                            Kicker(scanOutcomeLabel(s.result), color: s.result == "admitted" ? Theme.going : s.result == "undone" ? .secondary : Theme.out, size: 10)
                            VStack(alignment: .leading) {
                                Text([s.label, s.holder].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.callout))
                                Text([s.at.formatted(date: .omitted, time: .shortened), s.gate, s.by].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                        }
                    }
                    if let r = result, r.ok, let t = r.ticket { Button(tr("Undo the last check-in"), role: .destructive) { undo(t.id) } }
                } header: { SectionHeading(tr("Recent scans")) }
                .listRowBackground(Theme.card)
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .task { await refresh() }
        .sensoryFeedback(trigger: result) { _, new in new.map { $0.ok ? .success : .error } }
        .onDisappear { reader?.stop(); reader = nil }
    }

    /// NFC: the system sheet stays up and reads one tap after another, showing each result.
    private func startTap() {
        let prompt = tr("Hold the top of this iPhone to a ticket phone or NFC wristband.")
        let r = reader ?? NFCTicketReader { text in
            guard let text else { return tr("Couldn’t read that. Hold it still and try again.") }
            guard let res = await scan(text) else { return error ?? prompt }
            return "\(scanOutcomeLabel(res.result).uppercased()): \(res.message)"
        }
        reader = r
        r.begin(prompt: prompt)
    }

    @ViewBuilder private func resultCard(_ r: ScanResult) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(scanOutcomeLabel(r.result).uppercased()).font(Theme.display(40, relativeTo: .largeTitle))
            Text(r.message).font(.barlow(.title3, .semibold))
            if let t = r.ticket {
                Text(t.label + (t.accessible ? " · \(tr("Wheelchair space"))" : "")).font(.barlow(.title3, .bold))
                Text([t.tierName, t.holder, t.short].filter { !$0.isEmpty }.joined(separator: " · ")).font(.barlow(.callout))
            }
            if let at = r.checkedInAt { Text(tr("Checked in at {0}", at.formatted(date: .omitted, time: .shortened))).font(.barlow(.callout)) }
        }
        .foregroundStyle(.white)
        .padding(22)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(r.ok ? Color(hex: "#138a4a") : Color(hex: "#c0322b"))
        .accessibilityElement(children: .combine)
    }

    private func submitTyped() {
        let code = typed
        typed = ""
        Task { await scan(code, typed: true) }
    }

    @discardableResult private func scan(_ raw: String, typed: Bool = false) async -> ScanResult? {
        let code = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !code.isEmpty, !busy else { return nil }
        // The camera sees the same code many times a second: ignore repeats for a moment.
        if !typed, code == last.0, Date.now.timeIntervalSince(last.1) < 4 { return nil }
        last = (code, .now)
        busy = true
        defer { busy = false }
        do {
            var body: JSONBody = ["code": .string(code), "mode": .string(mode)]
            if !gate.isEmpty { body["gate"] = .string(gate) }
            let r: ScanResult = try await model.api.send("POST", "/ticket-events/\(eventId)/scan", body: body)
            result = r
            error = nil
            clearTask?.cancel()
            clearTask = Task { try? await Task.sleep(for: .seconds(r.ok ? 2.5 : 6)); if !Task.isCancelled { result = nil } }
            await refresh()
            return r
        } catch { self.error = error.userMessage; return nil }
    }

    private func refresh() async {
        if let l: ScanLog = try? await model.api.get("/ticket-events/\(eventId)/scans?mode=\(mode)") { log = l }
    }

    private func undo(_ itemId: String) {
        Task {
            do {
                try await model.api.send("DELETE", "/ticket-events/\(eventId)/checkins/\(itemId)")
                result = nil
                await refresh()
            } catch { self.error = error.userMessage }
        }
    }
}

/// VisionKit's live QR scanner.
struct QRScannerView: UIViewControllerRepresentable {
    let onCode: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let vc = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .fast, isHighFrameRateTrackingEnabled: false, isHighlightingEnabled: true)
        vc.delegate = context.coordinator
        try? vc.startScanning()
        return vc
    }
    func updateUIViewController(_ vc: DataScannerViewController, context: Context) {
        context.coordinator.onCode = onCode
        if !vc.isScanning { try? vc.startScanning() }
    }
    static func dismantleUIViewController(_ vc: DataScannerViewController, coordinator: Coordinator) { vc.stopScanning() }
    func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var onCode: (String) -> Void
        init(onCode: @escaping (String) -> Void) { self.onCode = onCode }
        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            for item in addedItems { if case .barcode(let b) = item, let text = b.payloadStringValue { onCode(text) } }
        }
        func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {
            if case .barcode(let b) = item, let text = b.payloadStringValue { onCode(text) }
        }
    }
}
