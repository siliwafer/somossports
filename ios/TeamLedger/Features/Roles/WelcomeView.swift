import SwiftUI

/// "What brings you here?": parent, player, coach, ref, organizer. Shown to new
/// accounts, and from Me → What you do here. Then the setup checklist.
struct WelcomeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var picked: Set<String> = []
    @State private var saved: MyRoles?
    @State private var busy = false
    @State private var error: String?

    static var choices: [(id: String, title: String, detail: String, symbol: String)] { [
        ("parent", tr("I'm a parent or guardian"), tr("Schedules, RSVPs, rides and payments for my kids"), "figure.and.child.holdinghands"),
        ("player", tr("I play"), tr("Rec leagues, pickup teams, subbing for teams that are short"), "figure.run"),
        ("coach", tr("I coach or manage a team"), tr("Schedule, roster, dues, live scores"), "person.3"),
        ("ref", tr("I ref"), tr("See my games and answer requests from leagues"), "flag.checkered"),
        ("organizer", tr("I run a league or rec center"), tr("Divisions, brackets, fields, refs, registration fees"), "trophy")
    ] }

    var body: some View {
        NavigationStack {
            List {
                if let saved {
                    Section {
                        ForEach(saved.setup) { step in
                            Button {
                                model.selectedTab = .me
                                dismiss()
                            } label: { SetupRow(step: step) }
                            .foregroundStyle(.primary)
                        }
                    } footer: {
                        Text(tr("You'll find each of these under Me. The checklist stays on Today until it's done.")).font(.barlow(.footnote))
                    }
                    .listRowBackground(Theme.card)
                } else {
                    Section {
                        ForEach(Self.choices, id: \.id) { c in
                            Button {
                                if picked.contains(c.id) { picked.remove(c.id) } else { picked.insert(c.id) }
                            } label: {
                                HStack(spacing: 14) {
                                    Image(systemName: c.symbol).font(.title3).frame(width: 36).foregroundStyle(Theme.pitch)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(c.title).font(.barlow(.body, .semibold))
                                        Text(c.detail).font(.barlow(.caption)).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Image(systemName: picked.contains(c.id) ? "checkmark.circle.fill" : "circle")
                                        .font(.title3).foregroundStyle(picked.contains(c.id) ? Theme.pitch : Color.secondary)
                                }
                                .padding(.vertical, 4)
                            }
                            .foregroundStyle(.primary)
                            .accessibilityAddTraits(picked.contains(c.id) ? .isSelected : [])
                        }
                    } footer: {
                        Text(tr("Pick all that fit. TeamLedger puts what you need first, and you can change this anytime from Me.")).font(.barlow(.footnote))
                    }
                    .listRowBackground(Theme.card)
                }
                ErrorBanner(message: error).listRowBackground(Color.clear)
            }
            .paper()
            .navigationTitle(saved == nil ? tr("What brings you here?") : tr("Where to start"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    if saved == nil {
                        Button(tr("Continue")) { save() }.disabled(picked.isEmpty || busy)
                    } else {
                        Button(tr("Done")) { dismiss() }
                    }
                }
            }
            .onAppear { picked = Set(model.roles?.picked ?? []) }
        }
        .interactiveDismissDisabled(model.roles?.onboarded == false && saved == nil)
    }

    private func save() {
        busy = true
        Task {
            do {
                let order = Self.choices.map(\.id).filter { picked.contains($0) }
                saved = try await model.api.send("PUT", "/me/roles", body: ["roles": JSONValue.array(order.map { .string($0) })] as JSONBody)
                model.roles = saved
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

struct SetupRow: View {
    let step: SetupStep
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: step.done ? "checkmark.square.fill" : "square").font(.title3).foregroundStyle(step.done ? Theme.going : Color.secondary)
            VStack(alignment: .leading, spacing: 2) {
                Text(step.title).font(.barlow(.body, .semibold)).strikethrough(step.done).foregroundStyle(step.done ? .secondary : .primary)
                Text(step.detail).font(.barlow(.caption)).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 2)
    }
}
