import SwiftUI
import QuickLook

/// A form's text with its fields in place: what's been filled in reads as part of the sentence
/// (bold, tinted, underlined); what hasn't shows the field's name, muted.
struct FormDocView: View {
    let doc: String?
    let fields: [FormField]
    var values: [String: String] = [:]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(FormDoc.parse(doc, fields: fields).enumerated()), id: \.offset) { _, b in
                switch b.kind {
                case .h: Text(text(b.parts)).font(.barlow(.headline, .bold)).padding(.top, 4)
                case .li:
                    HStack(alignment: .firstTextBaseline, spacing: 6) { Text("•"); Text(text(b.parts)) }
                        .padding(.leading, 4)
                case .p: Text(text(b.parts))
                }
            }
        }
        .font(.barlow(.body))
        .lineSpacing(4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
    }

    private func label(_ id: String) -> String {
        if let a = FormDoc.autoFields.first(where: { $0.id == id }) { return tr(a.label) }
        return fields.first { $0.id == id }?.label ?? id
    }

    private func text(_ parts: [FormDoc.Part]) -> AttributedString {
        var out = AttributedString()
        for p in parts {
            switch p {
            case .text(let s): out += AttributedString(s)
            case .field(let id):
                if let v = values[id], !v.isEmpty {
                    var a = AttributedString("\u{2009}\(v)\u{2009}")
                    a.inlinePresentationIntent = .stronglyEmphasized
                    a.backgroundColor = Theme.stripe
                    a.underlineStyle = Text.LineStyle(pattern: .solid, color: Theme.pitch)
                    out += a
                } else {
                    var a = AttributedString("\u{2009}\(label(id))\u{2009}")
                    a.foregroundColor = Theme.muted
                    a.backgroundColor = Theme.card
                    a.underlineStyle = Text.LineStyle(pattern: .dash, color: Theme.muted)
                    out += a
                }
            }
        }
        return out
    }
}

/// Downloads a signed copy's PDF and opens it in Quick Look, with a share button once it's here.
struct FormPdfButton: View {
    @Environment(AppModel.self) private var model
    let responseId: String
    let title: String
    let fileName: String
    var systemImage: String = "doc.richtext"
    @State private var file: URL?
    @State private var preview: URL?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Button { Task { await open() } } label: {
                    if busy { ProgressView() } else { Label(title, systemImage: systemImage) }
                }
                .disabled(busy)
                .buttonStyle(.borderless)
                if let file {
                    Spacer()
                    ShareLink(item: file) { Image(systemName: "square.and.arrow.up") }.buttonStyle(.borderless)
                }
            }
            if let error { Text(error).font(.barlow(.caption)).foregroundStyle(Theme.out) }
        }
        .quickLookPreview($preview)
    }

    private func open() async {
        if let file { preview = file; return }
        busy = true
        defer { busy = false }
        do {
            let data = try await model.api.data("/form-responses/\(responseId)/pdf")
            let dir = FileManager.default.temporaryDirectory.appending(path: "forms/\(responseId)")
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let safe = fileName.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
            let url = dir.appending(path: "\(safe.isEmpty ? "form" : safe).pdf")
            try data.write(to: url)
            file = url
            preview = url
            error = nil
        } catch { self.error = error.userMessage }
    }
}
