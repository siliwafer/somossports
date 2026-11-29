import SwiftUI

/// On a team page: dues and shared costs, forms, and season stats. Goes inside a List.
struct TeamExtrasSections: View {
    @Environment(AppModel.self) private var model
    let teamId: String
    let staff: Bool
    @State private var charges: [Charge] = []
    @State private var forms: [TLForm] = []
    @State private var stats: TeamStats?
    @State private var asking = false
    @State private var newForm: NewFormTarget?
    @State private var error: String?

    var body: some View {
        Group {
            Section {
                ForEach(charges) { c in
                    NavigationLink { ChargeView(charge: c) { updated in charges = charges.map { $0.id == updated.id ? updated : $0 } }.paper() } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(c.title).font(.barlow(.body, .semibold))
                            Text([c.kind == "dues" ? tr("{0} a player", money(c.amountCents)) : tr("{0} split", money(c.amountCents)), c.dueAt.map { tr("due {0}", $0.formatted(.dateTime.locale(L10n.locale).month().day())) }, c.canManage ? tr("{0}/{1} paid", c.totals.paidLines, c.totals.lines) : nil].compactMap { $0 }.joined(separator: " · "))
                                .font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                }
                if charges.isEmpty { Text(staff ? tr("Ask families for dues, or split a cost like a tournament fee.") : tr("Nothing owed to this team.")).font(.barlow(.callout)).foregroundStyle(.secondary) }
                if staff { Button(tr("Request payment"), systemImage: "plus") { asking = true } }
            } header: { SectionHeading(tr("Dues and costs")) }
            .listRowBackground(Theme.card)

            Section {
                ForEach(forms) { f in
                    NavigationLink { FormFillView(formId: f.id, playerId: nil).paper() } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(f.title).font(.barlow(.body, .semibold))
                                Text(f.from).font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text("\(f.done)/\(f.total)").font(.barlow(.caption, .bold)).foregroundStyle(f.done < f.total ? Theme.cone : .secondary)
                        }
                    }
                }
                if forms.isEmpty { Text(staff ? tr("Add a waiver or medical form; families sign it from Today.") : tr("No forms for this team.")).font(.barlow(.callout)).foregroundStyle(.secondary) }
                if staff {
                    Menu(tr("Add a form"), systemImage: "plus") {
                        Button(tr("Waiver")) { newForm = NewFormTarget(teamId: teamId, leagueId: nil, kind: "waiver") }
                        Button(tr("Medical form")) { newForm = NewFormTarget(teamId: teamId, leagueId: nil, kind: "medical") }
                        Button(tr("Custom")) { newForm = NewFormTarget(teamId: teamId, leagueId: nil, kind: "custom") }
                    }
                }
            } header: { SectionHeading(tr("Forms")) }
            .listRowBackground(Theme.card)

            if let stats, stats.record.w + stats.record.l + stats.record.t > 0 || stats.players.contains(where: { !$0.totals.isEmpty }) {
                Section {
                    let cols = stats.kinds.filter { k in stats.players.contains { $0.totals[k.id] != nil } }
                    ForEach(stats.players.filter { $0.games > 0 || $0.points > 0 || !$0.totals.isEmpty }) { p in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text("\(p.jersey.map { "#\($0) " } ?? "")\(p.name)").font(.barlow(.body, .semibold))
                                Spacer()
                                Text(tr("{0} pts · {1} GP", p.points, p.games)).font(.barlow(.caption, .bold))
                            }
                            Text(cols.compactMap { k in p.totals[k.id].map { "\(k.label) \($0)" } }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                } header: { SectionHeading(tr("Season {0}–{1}{2}", stats.record.w, stats.record.l, stats.record.t > 0 ? "–\(stats.record.t)" : "")) }
                .listRowBackground(Theme.card)
            }
            if let error { ErrorBanner(message: error).listRowBackground(Color.clear) }
        }
        .task(id: teamId) { await load() }
        .sheet(isPresented: $asking) { AskForMoneyView(teamId: teamId) { Task { await load() } } }
        .sheet(item: $newForm, onDismiss: { Task { await load() } }) { FormEditorSheet(mode: $0.mode) }
    }

    private func load() async {
        do {
            async let c: [Charge] = model.api.get("/teams/\(teamId)/charges")
            async let f: [TLForm] = model.api.get("/teams/\(teamId)/forms")
            async let s: TeamStats = model.api.get("/teams/\(teamId)/stats")
            (charges, forms, stats) = try await (c, f, s)
        } catch is CancellationError {} catch { self.error = error.userMessage }
    }
}

private struct AskForMoneyView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let teamId: String
    let done: () -> Void
    @State private var kind = "dues"
    @State private var title = ""
    @State private var amount = ""
    @State private var hasDue = false
    @State private var due = Date.now.addingTimeInterval(14 * 86400)
    @State private var note = ""
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Picker(tr("Kind"), selection: $kind) {
                    Text(tr("Dues")).tag("dues")
                    Text(tr("Split a cost")).tag("expense")
                }
                .pickerStyle(.segmented)
                TextField(kind == "dues" ? tr("What for (Spring dues)") : tr("What for (Tournament hotel)"), text: $title)
                TextField(kind == "dues" ? tr("Per player ($)") : tr("Total to split ($)"), text: $amount).keyboardType(.decimalPad)
                Toggle(tr("Due date"), isOn: $hasDue)
                if hasDue { DatePicker(tr("Due"), selection: $due, displayedComponents: .date) }
                TextField(tr("Note (what it covers)"), text: $note)
                ErrorBanner(message: error)
            }
            .navigationTitle(tr("Request payment"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(tr("Send")) { send() }.disabled(title.isEmpty || amount.isEmpty) }
            }
        }
    }

    private func send() {
        guard let amountCents = moneyCents(amount), amountCents > 0 else { error = tr("Enter an amount, like 85 or 12.50"); return }
        Task {
            do {
                var body: JSONBody = ["kind": .string(kind), "title": .string(title), "amountCents": .int(amountCents), "note": .opt(note)]
                // Due by the end of the chosen day, not the time of day it was picked.
                if hasDue { body["dueAt"] = .date(Calendar.current.date(bySettingHour: 23, minute: 59, second: 0, of: due) ?? due) }
                try await model.api.send("POST", "/teams/\(teamId)/charges", body: body)
                done()
                dismiss()
            } catch { self.error = error.userMessage }
        }
    }
}

/// One charge: who has paid; staff mark cash or waive.
struct ChargeView: View {
    @State private var refunding: PaymentLine?
    @Environment(AppModel.self) private var model
    @State var charge: Charge
    let changed: (Charge) -> Void
    @State private var error: String?

    var body: some View {
        List {
            Section {
                if let n = charge.note { Text(n).font(.barlow(.callout)) }
                if charge.canManage { LabeledContent(tr("Collected"), value: "\(money(charge.totals.paidCents)) · \(tr("{0}/{1} paid", charge.totals.paidLines, charge.totals.lines))") }
            }
            .listRowBackground(Theme.card)
            Section {
                ForEach(charge.lines) { l in
                    LineRow(line: l) {
                        Text(l.status == "paid" ? tr("Paid") : l.status == "due" ? tr("Due") : l.status == "refunded" ? tr("Refunded") : tr("Waived")).font(.barlow(.caption, .bold)).foregroundStyle(l.status == "due" ? Theme.cone : Theme.going)
                    }
                    .swipeActions {
                        if charge.canManage {
                            if l.status == "due" {
                                Button(tr("Paid")) { mark(l, "paid") }.tint(Theme.going)
                                Button(tr("Waive")) { mark(l, "waived") }
                            } else if l.status == "paid" && (l.method == "card" || l.method == "test") {
                                Button(tr("Refund")) { refunding = l }.tint(Theme.out)
                            } else if l.status != "refunded" {
                                Button(tr("Undo")) { mark(l, "due") }
                            }
                        }
                    }
                }
            } footer: { if charge.canManage { Text(tr("Swipe a family to mark cash or a check, or to waive it.")).font(.barlow(.footnote)) } }
            .listRowBackground(Theme.card)
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(charge.title)
        .confirmationDialog(tr("Refund {0} to their card?", money(refunding?.amountCents ?? 0)), isPresented: Binding(get: { refunding != nil }, set: { if !$0 { refunding = nil } }), titleVisibility: .visible) {
            Button(tr("Refund"), role: .destructive) { if let l = refunding { refund(l) } }
        }
    }

    private func refund(_ l: PaymentLine) {
        Task {
            do {
                charge = try await model.api.send("POST", "/payments/\(l.id)/refund")
                changed(charge)
                error = nil
            } catch { self.error = error.userMessage }
        }
    }

    private func mark(_ l: PaymentLine, _ status: String) {
        Task {
            do {
                charge = try await model.api.send("PATCH", "/payments/\(l.id)", body: ["status": status])
                changed(charge)
            } catch { self.error = error.userMessage }
        }
    }
}
