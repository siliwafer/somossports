@preconcurrency import CoreNFC
import Foundation

/// Tickets by tap at the gate, with Core NFC. Reads the same signed code as the QR code, from:
///  - an Android phone showing its ticket with "Tap to enter" on (Host Card Emulation): we SELECT
///    the Somos Sports AID and it answers with the code (see android `nfc/TicketNfc.kt`);
///  - an NFC wristband, card or sticker holding the code in an NDEF text or URI record.
/// The text goes to the same scan endpoint as the camera. iPhones can't be tapped as tickets
/// (third-party card emulation needs an Apple entitlement), and a phone can't read a tapped Wallet pass.
/// The sheet stays up between taps (until iOS times it out) so a gate can tap one after another.
final class NFCTicketReader: NSObject, NFCTagReaderSessionDelegate, @unchecked Sendable {
    /// F0 + "SOMOS1". Also in Info.plist (select-identifiers) and the Android apduservice.
    nonisolated static let aid = Data([0xF0, 0x53, 0x4F, 0x4D, 0x4F, 0x53, 0x31])

    nonisolated static var isAvailable: Bool { NFCTagReaderSession.readingAvailable }

    /// Called on the main actor with what a tap carried, or nil when it couldn't be read. Returns the line to show in the sheet.
    private let onRead: @MainActor (String?) async -> String
    private var session: NFCTagReaderSession?

    init(onRead: @escaping @MainActor (String?) async -> String) { self.onRead = onRead }

    func begin(prompt: String) {
        guard Self.isAvailable, session == nil else { return }
        session = NFCTagReaderSession(pollingOption: [.iso14443, .iso15693], delegate: self, queue: nil)
        session?.alertMessage = prompt
        session?.begin()
    }

    func stop() { session?.invalidate(); session = nil }

    nonisolated func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

    nonisolated func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
        Task { @MainActor in self.session = nil }
    }

    nonisolated func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
        guard let first = tags.first else { return }
        // Core NFC calls back on its own queue, one tag at a time.
        let s = Unchecked(session), t = Unchecked(first)
        session.connect(to: first) { error in
            let session = s.value, tag = t.value
            if error != nil { return self.finish(session, nil) }
            switch tag {
            case .iso7816(let t): self.readPhone(session, t)
            case .miFare(let t): self.readNDEF(session, t)
            case .iso15693(let t): self.readNDEF(session, t)
            case .feliCa(let t): self.readNDEF(session, t)
            @unknown default: self.finish(session, nil)
            }
        }
    }

    /// A ticket phone answers our SELECT with its code; anything else may be an NDEF Type 4 card.
    private nonisolated func readPhone(_ session: NFCTagReaderSession, _ tag: NFCISO7816Tag) {
        let select = NFCISO7816APDU(instructionClass: 0x00, instructionCode: 0xA4, p1Parameter: 0x04, p2Parameter: 0x00, data: Self.aid, expectedResponseLength: 256)
        let s = Unchecked(session), t = Unchecked(tag)
        tag.sendCommand(apdu: select) { data, sw1, sw2, error in
            let session = s.value, tag = t.value
            if error == nil, sw1 == 0x90, sw2 == 0x00, let code = String(data: data, encoding: .utf8), !code.isEmpty { return self.finish(session, code) }
            self.readNDEF(session, tag)
        }
    }

    private nonisolated func readNDEF(_ session: NFCTagReaderSession, _ tag: NFCNDEFTag) {
        let s = Unchecked(session)
        tag.readNDEF { message, _ in self.finish(s.value, message.flatMap(Self.text(of:))) }
    }

    /// The first record we can read as text: a text record, a URI, or a text/* MIME record.
    nonisolated static func text(of message: NFCNDEFMessage) -> String? {
        for r in message.records {
            if let uri = r.wellKnownTypeURIPayload() { return uri.absoluteString }
            if case let (text?, _) = r.wellKnownTypeTextPayload() { return text.trimmingCharacters(in: .whitespacesAndNewlines) }
            if r.typeNameFormat == .media, String(data: r.type, encoding: .ascii)?.hasPrefix("text/") == true, let s = String(data: r.payload, encoding: .utf8) { return s.trimmingCharacters(in: .whitespacesAndNewlines) }
        }
        return nil
    }

    /// Show the result in the sheet, then listen for the next tap.
    private nonisolated func finish(_ session: NFCTagReaderSession, _ text: String?) {
        let s = Unchecked(session)
        Task { @MainActor in
            let session = s.value
            let line = await self.onRead(text)
            session.alertMessage = line
            try? await Task.sleep(for: .seconds(1.2))
            session.restartPolling()
        }
    }
}

/// Core NFC objects are only used from its callbacks and the main actor, one tap at a time.
private struct Unchecked<T>: @unchecked Sendable { nonisolated(unsafe) let value: T; nonisolated init(_ v: T) { value = v } }
