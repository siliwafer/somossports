import SwiftUI

struct ScheduleSearchRoute: Hashable {}

/// Schedule search results: upcoming soonest first, then past latest first.
struct EventSearch: Decodable {
    var upcoming: [TeamEvent]
    var past: [TeamEvent]
}

/// Search the family and coaching schedule, a year back and a year ahead.
struct ScheduleSearchView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var result: EventSearch?
    @State private var searching = false
    @State private var error: String?
    @State private var active = false

    private var trimmed: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func byDay(_ events: [TeamEvent]) -> [(Date, [TeamEvent])] {
        var out: [(Date, [TeamEvent])] = []
        for e in events {
            let day = Calendar.current.startOfDay(for: e.startsAt)
            if let last = out.last, last.0 == day { out[out.count - 1].1.append(e) } else { out.append((day, [e])) }
        }
        return out
    }

    var body: some View {
        List {
            if let error { ErrorBanner(message: error).listRowBackground(Color.clear) }
            if let r = result {
                group(tr("Upcoming"), byDay(r.upcoming), key: "u")
                group(tr("Past"), byDay(r.past), key: "p")
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.paper)
        .overlay {
            if trimmed.isEmpty {
                ContentUnavailableView {
                    Label(tr("Search the schedule"), systemImage: "magnifyingglass")
                } description: {
                    Text(tr("Search a year back and a year ahead: games, practices, opponents, fields and kids."))
                }
            } else if let r = result, r.upcoming.isEmpty && r.past.isEmpty && !searching {
                ContentUnavailableView.search(text: trimmed)
            }
        }
        .navigationTitle(tr("Search"))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, isPresented: $active, placement: .navigationBarDrawer(displayMode: .always), prompt: tr("Team, opponent, place or kid"))
        .onAppear { active = true }
        .task(id: trimmed) {
            guard !trimmed.isEmpty else { result = nil; error = nil; return }
            try? await Task.sleep(for: .milliseconds(250))
            if Task.isCancelled { return }
            searching = true
            defer { searching = false }
            do {
                let q = trimmed.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&+=?#"))) ?? ""
                let r: EventSearch = try await model.api.get("/events/search?q=\(q)")
                if !Task.isCancelled { result = r; error = nil }
            } catch is CancellationError {
            } catch let e as URLError where e.code == .cancelled {
            } catch { self.error = error.userMessage }
        }
    }

    @ViewBuilder private func group(_ title: String, _ days: [(Date, [TeamEvent])], key: String) -> some View {
        ForEach(Array(days.enumerated()), id: \.offset) { i, item in
            Section {
                ForEach(item.1) { e in
                    NavigationLink(value: EventRoute(id: e.id)) { EventRow(event: e) { _ in } }
                        .listRowBackground(Theme.card)
                }
            } header: {
                VStack(alignment: .leading, spacing: 6) {
                    if i == 0 { Kicker(title, color: Theme.pitch, size: 12) }
                    DayHeader(day: item.0)
                }
                .textCase(nil)
            }
            .id("\(key)-\(i)")
        }
    }
}
