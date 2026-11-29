import SwiftUI

/// Something to report: a person, team, organization, post, ticketed event or chat message.
struct ReportTarget: Identifiable, Hashable {
    /// user, team, org, post, ticket_event, message or stream (a live stream or game video).
    let kind: String
    let targetId: String
    var name: String? = nil
    var id: String { "\(kind):\(targetId)" }
}

/// Report someone or something. A message goes to the people responsible for the conversation
/// (and Somos Sports); everything else goes to Somos Sports. The person reported never learns who reported them.
struct ReportSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let target: ReportTarget
    @State private var category = "abuse"
    @State private var reason = ""
    @State private var error: String?
    @State private var busy = false
    @State private var sent = false

    private var categories: [(String, String)] {
        [("abuse", tr("Bullying, harassment or threats")),
         ("child_safety", tr("A child’s safety")),
         ("fraud", tr("Scam or fraud (fake team, money taken)")),
         ("impersonation", tr("Pretending to be someone else")),
         ("spam", tr("Spam")),
         ("other", tr("Something else"))]
    }

    var body: some View {
        NavigationStack {
            Form {
                if sent {
                    Section {
                        Text(tr("Thanks for telling us")).font(Theme.display(22, relativeTo: .title3))
                        Text("\(target.kind == "message" ? tr("The people responsible for this conversation and Somos Sports will look at it.") : tr("Somos Sports will look at it.")) \(tr("They won’t be told who reported them."))")
                            .font(.barlow(.callout))
                        if category == "child_safety" { Text(tr("If a child is in danger right now, call 911.")).font(.barlow(.callout, .semibold)) }
                    }
                } else {
                    Picker(tr("What’s wrong?"), selection: $category) {
                        ForEach(categories, id: \.0) { Text($0.1).tag($0.0) }
                    }
                    Section(tr("Tell us what happened")) {
                        TextField(tr("Tell us what happened"), text: $reason, axis: .vertical).lineLimit(4...8)
                            .onChange(of: reason) { if reason.count > 1000 { reason = String(reason.prefix(1000)) } }
                    }
                    ErrorBanner(message: error)
                }
            }
            .paper()
            .navigationTitle(target.name.map { tr("Report {0}", $0) } ?? tr("Report"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if sent {
                    ToolbarItem(placement: .confirmationAction) { Button(tr("Done")) { dismiss() } }
                } else {
                    ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(tr("Send report")) { Task { await send() } }
                            .disabled(busy || reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func send() async {
        busy = true
        defer { busy = false }
        error = nil
        do {
            if target.kind == "message" {
                try await model.api.send("POST", "/messages/\(target.targetId)/report", body: ["reason": reason, "category": category])
            } else {
                try await model.api.send("POST", "/reports", body: ["targetKind": target.kind, "targetId": target.targetId, "category": category, "reason": reason])
            }
            sent = true
        } catch { self.error = error.userMessage }
    }
}

extension View {
    /// A "…" toolbar menu with Report in it, when there's something to report (nil hides it).
    func reportMenu(_ target: ReportTarget?) -> some View { modifier(ReportMenu(target: target)) }
}

private struct ReportMenu: ViewModifier {
    let target: ReportTarget?
    @State private var reporting: ReportTarget?
    func body(content: Content) -> some View {
        content
            .toolbar {
                if let target {
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu {
                            Button(tr("Report"), systemImage: "flag") { reporting = target }
                        } label: { Image(systemName: "ellipsis") }
                    }
                }
            }
            .sheet(item: $reporting) { ReportSheet(target: $0) }
    }
}
