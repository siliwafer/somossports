import SwiftUI

nonisolated struct PayoutTransfer: Codable, Sendable, Hashable, Identifiable {
    let id: String
    let title: String
    let amountCents: Int
    /// held, sent, failed or reversed.
    let status: String
    let holdUntil: Date?
    let createdAt: Date
    let sentAt: Date?
    let recipient: String?
}

nonisolated struct PayoutAccount: Codable, Sendable, Hashable {
    struct ViaClub: Codable, Sendable, Hashable { let id: String; let name: String; let status: String }
    let payeeKind: String
    let payeeId: String
    let name: String
    let provider: String?
    /// none, onboarding, pending, action or ready.
    let status: String
    let payoutsEnabled: Bool
    let canManage: Bool
    let viaClub: ViaClub?
    let heldCents: Int
    let sentCents: Int
    let failedCents: Int
    let recent: [PayoutTransfer]
}

/// Where a team or organization gets paid: connect a bank account through Stripe (in the
/// browser), then see what's been sent and what's waiting. Goes inside a List; shows nothing
/// to people who can't see it.
struct PayoutsSection: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase
    /// "team" or "org".
    let kind: String
    let id: String
    @State private var acct: PayoutAccount?
    @State private var busy = false
    @State private var error: String?
    @State private var showAll = false

    var body: some View {
        Group {
            if let a = acct {
                let usesClub = a.status == "none" && a.viaClub?.status == "ready"
                Section {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(usesClub ? tr("Paid through {0}", a.viaClub!.name) : label(a.status))
                                .font(.barlow(.caption, .bold))
                                .foregroundStyle(a.status == "ready" || usesClub ? Theme.going : a.status == "pending" ? Theme.muted : Theme.maybe)
                            Text(explain(a, usesClub: usesClub)).font(.barlow(.callout)).foregroundStyle(.secondary)
                        }
                        Spacer()
                    }
                    if a.canManage {
                        if ["none", "onboarding", "action"].contains(a.status) {
                            Button(a.status == "none" ? tr("Set up payouts") : a.status == "onboarding" ? tr("Finish setup") : tr("Update details")) { open("onboard") }
                                .buttonStyle(.borderedProminent).disabled(busy)
                        } else if a.provider == "stripe" {
                            Button(tr("Stripe dashboard ↗")) { open("dashboard") }.disabled(busy)
                        }
                    } else if a.status != "ready" && !usesClub {
                        Text(kind == "team" ? tr("The head coach can set this up.") : tr("An organization admin can set this up.")).font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                    if a.provider == "test" { Text(tr("Test mode: no money moves.")).font(.barlow(.caption)).foregroundStyle(.secondary) }
                    if !a.recent.isEmpty {
                        HStack(spacing: 14) {
                            Text(tr("{0} sent", money(a.sentCents)))
                            if a.heldCents > 0 { Text(tr("{0} waiting", money(a.heldCents))).foregroundStyle(Theme.accentText) }
                            if a.failedCents > 0 { Text(tr("{0} delayed", money(a.failedCents))).foregroundStyle(Theme.maybe) }
                        }
                        .font(.barlow(.caption, .bold))
                        ForEach(showAll ? a.recent : Array(a.recent.prefix(5))) { t in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(t.title).font(.barlow(.body))
                                    Text(t.createdAt.formatted(.dateTime.locale(L10n.locale).month().day())).font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                                Spacer()
                                VStack(alignment: .trailing, spacing: 2) {
                                    Text(money(t.amountCents)).font(.barlow(.body, .semibold))
                                    Text(state(t)).font(.barlow(.caption)).foregroundStyle(t.status == "sent" ? Theme.going : .secondary)
                                }
                            }
                        }
                        if a.recent.count > 5 { Button(showAll ? tr("Show less") : tr("Show all")) { showAll.toggle() } }
                    }
                    if let error { ErrorBanner(message: error) }
                } header: { SectionHeading(tr("Payouts")) }
                .listRowBackground(Theme.card)
            }
        }
        .task(id: id) { await load() }
        // Back from Stripe in the browser: see where the account stands.
        .onChange(of: phase) { _, now in if now == .active { Task { await load() } } }
    }

    private func label(_ s: String) -> String {
        switch s {
        case "ready": tr("Payouts on")
        case "pending": tr("Stripe is checking")
        case "action": tr("Needs your attention")
        case "onboarding": tr("Not finished")
        default: tr("Not set up")
        }
    }

    private func explain(_ a: PayoutAccount, usesClub: Bool) -> String {
        if a.status == "ready" { return tr("Card payments go to your bank account. Stripe pays out weekly.") }
        if usesClub, let c = a.viaClub { return tr("Card payments go to {0}’s bank account. Set up your own to be paid directly.", c.name) }
        switch a.status {
        case "pending": return tr("Stripe is verifying your details. This usually takes a few minutes, sometimes a day or two.")
        case "action": return tr("Stripe needs a little more information before it can send money.")
        case "onboarding": return tr("Finish setting up with Stripe to get paid.")
        default: return tr("Connect a bank account to receive card payments. Stripe checks your identity and bank details; we never see them.")
        }
    }

    private func state(_ t: PayoutTransfer) -> String {
        switch t.status {
        case "sent": t.recipient.map { tr("Sent to {0}", $0) } ?? tr("Sent")
        case "reversed": tr("Refunded")
        case "failed": tr("Retrying")
        default: t.holdUntil != nil ? tr("After the event") : tr("Waiting")
        }
    }

    private func load() async {
        // 404 means this person can't see it: show nothing.
        do { acct = try await model.api.get("/payouts/\(kind)/\(id)") } catch is CancellationError {} catch { acct = nil }
    }

    private func open(_ path: String) {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                let c: CheckoutURL = try await model.api.send("POST", "/payouts/\(kind)/\(id)/\(path)")
                // Stripe's pages open in the browser; a test server just connects and comes back here.
                if c.url.hasPrefix("http"), let url = URL(string: c.url), url.host != model.webURL("").host { openURL(url) }
                await load()
            } catch { self.error = error.userMessage }
        }
    }
}
