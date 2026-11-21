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
    @State private var error: String?

    var body: some View {
        Group {
            Section {
                ForEach(charges) { c in
                    NavigationLink { ChargeView(charge: c) { updated in charges = charges.map { $0.id == updated.id ? updated : $0 } }.paper() } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(c.title).font(.barlow(.body, .semibold))
                            Text("\(c.kind == "dues" ? "\(money(c.amountCents)) a player" : "\(money(c.amountCents)) split")\(c.dueAt.map { " · due \($0.formatted(.dateTime.month().day()))" } ?? "")\(c.canManage ? " · \(c.totals.paidLines)/\(c.totals.lines) paid" : "")")
                                .font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                }
                if charges.isEmpty { Text(staff ? "Ask families for dues, or split a cost like a tournament fee." : "Nothing owed to this team.").font(.barlow(.callout)).foregroundStyle(.secondary) }
                if staff { Button("Ask for money", systemImage: "plus") { asking = true } }
            } header: { SectionHeading("Dues and costs") }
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
                if forms.isEmpty { Text(staff ? "Add a waiver or medical form; families sign it from Today." : "No forms for this team.").font(.barlow(.callout)).foregroundStyle(.secondary) }
                if staff {
                    Menu("Add a form", systemImage: "plus") {
                        Button("Waiver") { addForm("waiver") }
                        Button("Medical form") { addForm("medical") }
                    }
                }
            } header: { SectionHeading("Forms") }
            .listRowBackground(Theme.card)

            if let stats, stats.record.w + stats.record.l + stats.record.t > 0 || stats.players.contains(where: { !$0.totals.isEmpty }) {
                Section {
                    let cols = stats.kinds.filter { k in stats.players.contains { $0.totals[k.id] != nil } }
                    ForEach(stats.players.filter { $0.games > 0 || $0.points > 0 || !$0.totals.isEmpty }) { p in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text("\(p.jersey.map { "#\($0) " } ?? "")\(p.name)").font(.barlow(.body, .semibold))
                                Spacer()
                                Text("\(p.points) pts · \(p.games) GP").font(.barlow(.caption, .bold))
                            }
                            Text(cols.compactMap { k in p.totals[k.id].map { "\(k.label) \($0)" } }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                } header: { SectionHeading("Season \(stats.record.w)–\(stats.record.l)\(stats.record.t > 0 ? "–\(stats.record.t)" : "")") }
                .listRowBackground(Theme.card)
            }
            if let error { ErrorBanner(message: error).listRowBackground(Color.clear) }
        }
        .task(id: teamId) { await load() }
        .sheet(isPresented: $asking) { AskForMoneyView(teamId: teamId) { Task { await load() } } }
    }

    private func load() async {
        do {
            async let c: [Charge] = model.api.get("/teams/\(teamId)/charges")
            async let f: [TLForm] = model.api.get("/teams/\(teamId)/forms")
            async let s: TeamStats = model.api.get("/teams/\(teamId)/stats")
            (charges, forms, stats) = try await (c, f, s)
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }

    private func addForm(_ kind: String) {
        Task {
            do {
                try await model.api.send("POST", "/teams/\(teamId)/forms", body: ["kind": kind])
                await load()
            } catch { self.error = error.localizedDescription }
        }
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
                Picker("Kind", selection: $kind) {
                    Text("Dues").tag("dues")
                    Text("Split a cost").tag("expense")
                }
                .pickerStyle(.segmented)
                TextField(kind == "dues" ? "What for (Spring dues)" : "What for (Tournament hotel)", text: $title)
                TextField(kind == "dues" ? "Per player ($)" : "Total to split ($)", text: $amount).keyboardType(.decimalPad)
                Toggle("Due date", isOn: $hasDue)
                if hasDue { DatePicker("Due", selection: $due, displayedComponents: .date) }
                TextField("Note (what it covers)", text: $note)
                ErrorBanner(message: error)
            }
            .navigationTitle("Ask for money")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Send") { send() }.disabled(title.isEmpty || amount.isEmpty) }
            }
        }
    }

    private func send() {
        guard let d = Double(amount.replacingOccurrences(of: "$", with: "")), d > 0 else { error = "Enter an amount, like 85 or 12.50"; return }
        Task {
            do {
                var body: JSONBody = ["kind": .string(kind), "title": .string(title), "amountCents": .int(Int((d * 100).rounded())), "note": .opt(note)]
                if hasDue { body["dueAt"] = .date(due) }
                try await model.api.send("POST", "/teams/\(teamId)/charges", body: body)
                done()
                dismiss()
            } catch { self.error = error.localizedDescription }
        }
    }
}

/// One charge: who has paid; staff mark cash or waive.
struct ChargeView: View {
    @Environment(AppModel.self) private var model
    @State var charge: Charge
    let changed: (Charge) -> Void
    @State private var error: String?

    var body: some View {
        List {
            Section {
                if let n = charge.note { Text(n).font(.barlow(.callout)) }
                if charge.canManage { LabeledContent("Collected", value: "\(money(charge.totals.paidCents)) · \(charge.totals.paidLines)/\(charge.totals.lines) paid") }
            }
            .listRowBackground(Theme.card)
            Section {
                ForEach(charge.lines) { l in
                    LineRow(line: l) {
                        Text(l.status == "paid" ? "Paid" : l.status == "due" ? "Due" : "Waived").font(.barlow(.caption, .bold)).foregroundStyle(l.status == "due" ? Theme.cone : Theme.going)
                    }
                    .swipeActions {
                        if charge.canManage {
                            if l.status == "due" {
                                Button("Paid") { mark(l, "paid") }.tint(Theme.going)
                                Button("Waive") { mark(l, "waived") }
                            } else if l.method != "card" {
                                Button("Undo") { mark(l, "due") }
                            }
                        }
                    }
                }
            } footer: { if charge.canManage { Text("Swipe a family to mark cash or a check, or to waive it.").font(.barlow(.footnote)) } }
            .listRowBackground(Theme.card)
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(charge.title)
    }

    private func mark(_ l: PaymentLine, _ status: String) {
        Task {
            do {
                charge = try await model.api.send("PATCH", "/payments/\(l.id)", body: ["status": status])
                changed(charge)
            } catch { self.error = error.localizedDescription }
        }
    }
}
