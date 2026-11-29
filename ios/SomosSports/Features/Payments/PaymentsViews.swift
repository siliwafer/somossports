import SwiftUI

/// What your family owes and has paid (and league fees for teams you coach).
/// Paying opens Stripe Checkout in the browser.
struct PaymentsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase
    @State private var p: MyPayments?
    @State private var error: String?

    var body: some View {
        List {
            if let p {
                if p.provider == "test" { Text(tr("Development server: paying marks it paid without charging a card.")).font(.barlow(.caption)).foregroundStyle(.secondary).listRowBackground(Color.clear) }
                if p.provider == nil { Text(tr("Card payments aren't set up on this server yet. Your coach or league can mark cash or checks as paid.")).font(.barlow(.caption)).foregroundStyle(.secondary).listRowBackground(Color.clear) }
                Section {
                    ForEach(p.due) { l in
                        LineRow(line: l) {
                            if l.canPay && p.provider != nil { Button(tr("Pay")) { pay(l) }.buttonStyle(.borderedProminent) }
                        }
                    }
                    if p.due.isEmpty { Text(tr("Nothing due. You're all paid up.")).foregroundStyle(.secondary) }
                } header: { SectionHeading(tr("Due")) }
                .listRowBackground(Theme.card)
                if !p.paid.isEmpty {
                    Section {
                        ForEach(p.paid) { l in LineRow(line: l) { EmptyView() } }
                    } header: { SectionHeading(tr("History")) }
                    .listRowBackground(Theme.card)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(tr("Payments"))
        .task { await load() }
        .refreshable { await load() }
        // Back from the browser: check whether it went through.
        .onChange(of: phase) { _, now in if now == .active { Task { await load() } } }
    }

    private func load() async {
        do { p = try await model.api.get("/payments"); error = nil } catch is CancellationError {} catch { self.error = error.userMessage }
    }

    private func pay(_ l: PaymentLine) {
        Task {
            do {
                let c: CheckoutURL = try await model.api.send("POST", "/payments/\(l.id)/checkout")
                if let url = model.absolute(c.url) { openURL(url) }
                await load()
            } catch { self.error = error.userMessage }
        }
    }
}

struct LineRow<Trailing: View>: View {
    let line: PaymentLine
    @ViewBuilder let trailing: () -> Trailing
    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("\(line.title)\(line.playerName.map { " · \($0)" } ?? "")").font(.barlow(.body, .semibold))
                Text(detail).font(.barlow(.caption)).foregroundStyle(.secondary)
            }
            Spacer()
            Text(money(line.amountCents)).font(Theme.display(18, relativeTo: .headline)).monospacedDigit().foregroundStyle(line.status == "waived" ? .secondary : .primary)
            trailing()
        }
    }
    private var detail: String {
        var parts = [line.from]
        if line.teamId != nil { parts.append(line.payer) }
        switch line.status {
        case "paid": parts.append(tr(line.method == "cash" ? "paid in cash or check {0}" : "paid {0}", line.paidAt?.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted).locale(L10n.locale)) ?? ""))
        case "waived": parts.append(tr("waived"))
        default: if let d = line.dueAt { parts.append(tr("due {0}", d.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted).locale(L10n.locale)))) }
        }
        return parts.joined(separator: " · ")
    }
}

nonisolated struct RemindResult: Decodable, Sendable { let players: Int; let people: Int; let posted: Bool }
