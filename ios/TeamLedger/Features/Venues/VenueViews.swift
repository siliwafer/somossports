import SwiftUI

/// The venues block on an organization's page: its venues, and a new one for admins and ticketing staff.
struct OrgVenuesSection: View {
    @Environment(AppModel.self) private var model
    let org: OrgDetail
    let reload: () async -> Void
    @State private var creating = false
    @State private var name = ""
    @State private var address = ""
    @State private var error: String?

    var body: some View {
        Section {
            ForEach(org.venues ?? []) { v in
                NavigationLink { VenueDetailView(venueId: v.id).paper() } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(v.name).font(.barlow(.body, .semibold))
                        Text([v.address, v.hasChart ? tr("{0} sections · capacity {1}", v.sectionCount, v.capacity.formatted()) : tr("No seating chart yet")].compactMap { $0 }.joined(separator: " · "))
                            .font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                }
            }
            if (org.venues ?? []).isEmpty { Text(tr("Add the fields, gyms and stadiums you run to sell tickets for games and events there.")).font(.barlow(.callout)).foregroundStyle(.secondary) }
            if org.canTicket == true { ActionRow(title: tr("New venue"), symbol: "plus") { name = ""; address = ""; creating = true } }
            ErrorBanner(message: error)
        } header: { SectionHeading(tr("Venues")) }
        .listRowBackground(Theme.card)
        .alert(tr("New venue"), isPresented: $creating) {
            TextField(tr("Venue name"), text: $name)
            TextField(tr("Address"), text: $address)
            Button(tr("Cancel"), role: .cancel) {}
            Button(tr("Create venue")) {
                Task {
                    do {
                        let _: VenueDetail = try await model.api.send("POST", "/orgs/\(org.id)/venues", body: ["name": .string(name), "address": .opt(address)] as JSONBody)
                        error = nil
                        await reload()
                    } catch { self.error = error.userMessage }
                }
            }
        } message: { Text(tr("Draw its sections and seats on the web after you upload a top-down image.")) }
    }
}

/// One venue: its seating chart, sections and seats. Charts are drawn on the web; here staff look them up.
struct VenueDetailView: View {
    @Environment(AppModel.self) private var model
    let venueId: String
    @State private var venue: VenueDetail?
    @State private var picked: ChartPick?
    @State private var error: String?

    var body: some View {
        List {
            if let v = venue {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(v.name).font(Theme.display(26, relativeTo: .title2))
                        if let a = v.address { Text(a).font(.barlow(.caption)).foregroundStyle(.secondary) }
                        Text(tr("{0} sections · capacity {1}", v.sectionCount, v.capacity.formatted())).font(.barlow(.caption, .semibold))
                    }
                }
                .listRowBackground(Theme.card)

                Section {
                    if v.hasChart || !v.sections.isEmpty {
                        SeatingChartView(venue: v, imageURL: v.imageUrl.flatMap(model.absolute), picked: $picked)
                            .listRowInsets(EdgeInsets())
                    } else {
                        Text(tr("No seating chart yet")).font(.barlow(.callout)).foregroundStyle(.secondary)
                    }
                    if let p = picked, let s = v.sections.first(where: { $0.id == p.sectionId }) { pickedRow(s, seatId: p.seatId) }
                } header: { SectionHeading(tr("Seating chart")) } footer: {
                    if v.canManage {
                        Link(destination: model.webURL("venues/\(v.id)")) {
                            Text(tr("Draw sections and seats on the web")).font(.barlow(.footnote, .semibold))
                        }
                    } else {
                        Text(tr("Pinch to zoom. Tap a seat or section to see it.")).font(.barlow(.footnote))
                    }
                }
                .listRowBackground(Theme.card)

                if !v.sections.isEmpty {
                    Section {
                        ForEach(v.sections) { s in
                            Button { picked = ChartPick(sectionId: s.id, seatId: nil) } label: {
                                HStack {
                                    Circle().fill(Color(hex: s.color)).frame(width: 10, height: 10)
                                    Text(s.name).font(.barlow(.body, .semibold)).foregroundStyle(.primary)
                                    Spacer()
                                    Text(s.isGA ? tr("GA · {0}", s.capacity) : tr("{0} seats", s.seats.count)).font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                        }
                    } header: { SectionHeading(tr("Sections")) }
                    .listRowBackground(Theme.card)
                }
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(venue?.name ?? tr("Venue"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    @ViewBuilder private func pickedRow(_ s: VenueSection, seatId: String?) -> some View {
        HStack(spacing: 10) {
            Circle().fill(Color(hex: s.color)).frame(width: 12, height: 12)
            VStack(alignment: .leading, spacing: 2) {
                if let seat = s.seats.first(where: { $0.id == seatId }) {
                    Text(tr("{0} · Row {1}, seat {2}", s.name, seat.row, seat.seat)).font(.barlow(.body, .semibold))
                    if seat.accessible { Label(tr("Wheelchair space"), systemImage: "figure.roll").font(.barlow(.caption)) }
                } else {
                    Text(s.name).font(.barlow(.body, .semibold))
                    Text(s.isGA ? tr("General admission · {0} people", s.capacity) : tr("{0} seats in {1} rows", s.seats.count, Set(s.seats.map(\.row)).count))
                        .font(.barlow(.caption)).foregroundStyle(.secondary)
                }
            }
        }
    }

    private func load() async {
        do {
            venue = try await model.api.get("/venues/\(venueId)")
            error = nil
        } catch { self.error = error.userMessage }
    }
}

nonisolated struct ChartPick: Equatable, Sendable {
    let sectionId: String
    let seatId: String?
}

/// The chart image with sections and seats drawn over it. Pinch to zoom, drag to pan, tap to pick.
struct SeatingChartView: View {
    let venue: VenueDetail
    let imageURL: URL?
    @Binding var picked: ChartPick?
    @State private var zoom: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1

    private var aspect: CGFloat {
        guard let w = venue.imageWidth, let h = venue.imageHeight, h > 0 else { return 1.6 }
        return CGFloat(w) / CGFloat(h)
    }

    var body: some View {
        GeometryReader { geo in
            let width = geo.size.width * min(6, max(1, zoom * pinch))
            let size = CGSize(width: width, height: width / aspect)
            ScrollView([.horizontal, .vertical]) {
                ZStack {
                    if let imageURL {
                        AsyncImage(url: imageURL) { $0.resizable() } placeholder: { Theme.paper }
                    } else {
                        Theme.paper
                    }
                    Canvas { ctx, size in draw(ctx, size) }
                }
                .frame(width: size.width, height: size.height)
                .contentShape(Rectangle())
                .gesture(SpatialTapGesture().onEnded { picked = hit($0.location, size) })
            }
            .scrollIndicators(.hidden)
            .simultaneousGesture(
                MagnifyGesture()
                    .updating($pinch) { v, s, _ in s = v.magnification }
                    .onEnded { zoom = min(6, max(1, zoom * $0.magnification)) }
            )
            .overlay(alignment: .bottomTrailing) {
                HStack(spacing: 0) {
                    Button { withAnimation { zoom = max(1, zoom / 1.5) } } label: { Image(systemName: "minus").frame(width: 34, height: 30) }
                    Button { withAnimation { zoom = min(6, zoom * 1.5) } } label: { Image(systemName: "plus").frame(width: 34, height: 30) }
                }
                .buttonStyle(.plain)
                .background(.thinMaterial, in: .capsule)
                .padding(8)
                .accessibilityLabel(tr("Zoom"))
            }
        }
        .aspectRatio(aspect, contentMode: .fit)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(tr("Seating chart of {0}", venue.name))
    }

    private func pt(_ p: [Double], _ size: CGSize) -> CGPoint { CGPoint(x: p[0] * size.width, y: p[1] * size.height) }
    private func seatRadius(_ size: CGSize) -> CGFloat { max(1.2, size.width / 1000 * 4) }

    private func draw(_ ctx: GraphicsContext, _ size: CGSize) {
        let r = seatRadius(size)
        for s in venue.sections {
            let color = Color(hex: s.color)
            let on = picked?.sectionId == s.id
            var poly = Path()
            if let first = s.points.first {
                poly.move(to: pt(first, size))
                for p in s.points.dropFirst() { poly.addLine(to: pt(p, size)) }
                poly.closeSubpath()
            }
            ctx.fill(poly, with: .color(color.opacity(on ? 0.34 : 0.22)))
            ctx.stroke(poly, with: .color(color), lineWidth: on ? 3 : 1.5)
            for seat in s.seats {
                let c = CGPoint(x: seat.x * size.width, y: seat.y * size.height)
                let rect = CGRect(x: c.x - r, y: c.y - r, width: r * 2, height: r * 2)
                let shape = seat.accessible ? Path(roundedRect: rect, cornerRadius: r * 0.3) : Path(ellipseIn: rect)
                ctx.fill(shape, with: .color(seat.accessible ? Color(hex: "#1d4ed8") : color))
                if picked?.seatId == seat.id { ctx.stroke(Path(ellipseIn: rect.insetBy(dx: -2, dy: -2)), with: .color(.primary), lineWidth: 2) }
            }
            let n = Double(max(1, s.points.count))
            let centre = CGPoint(x: s.points.reduce(0) { $0 + $1[0] } / n * size.width, y: s.points.reduce(0) { $0 + $1[1] } / n * size.height)
            let label = Text(s.name).font(.system(size: max(9, min(16, size.width / 70)), weight: .bold)).foregroundStyle(.black)
            ctx.draw(label, at: centre)
            if s.isGA { ctx.draw(Text(tr("GA · {0}", s.capacity)).font(.system(size: max(8, min(12, size.width / 95)), weight: .semibold)).foregroundStyle(.black), at: CGPoint(x: centre.x, y: centre.y + max(10, size.width / 60))) }
        }
    }

    /// The seat under the finger (within a few points), else the section it's in.
    private func hit(_ p: CGPoint, _ size: CGSize) -> ChartPick? {
        let reach = max(seatRadius(size) * 2, 10)
        var best: (ChartPick, CGFloat)?
        for s in venue.sections {
            for seat in s.seats {
                let d = hypot(seat.x * size.width - p.x, seat.y * size.height - p.y)
                if d < reach, d < (best?.1 ?? .infinity) { best = (ChartPick(sectionId: s.id, seatId: seat.id), d) }
            }
        }
        if let best { return best.0 }
        let x = p.x / size.width, y = p.y / size.height
        for s in venue.sections.reversed() where inside(x, y, s.points) { return ChartPick(sectionId: s.id, seatId: nil) }
        return nil
    }

    private func inside(_ x: Double, _ y: Double, _ poly: [[Double]]) -> Bool {
        var result = false
        var j = poly.count - 1
        for i in poly.indices {
            let (xi, yi, xj, yj) = (poly[i][0], poly[i][1], poly[j][0], poly[j][1])
            if (yi > y) != (yj > y), x < (xj - xi) * (y - yi) / (yj - yi) + xi { result.toggle() }
            j = i
        }
        return result
    }
}
