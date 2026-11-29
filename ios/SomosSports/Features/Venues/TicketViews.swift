import SwiftUI
import SafariServices
import PassKit
import CoreImage.CIFilterBuiltins

// MARK: - Chart

/// A seating chart coloured by price tier. Staff tap sections to price them; buyers tap seats to pick them (taken seats are grey).
struct TicketChartView: View {
    let sections: [ChartSectionModel]
    let tiers: [TicketTier]
    let imageURL: URL?
    let imageWidth: Int?
    let imageHeight: Int?
    var selected: Set<String> = []
    var highlight: String? = nil
    var onSeat: ((ChartSeatModel, ChartSectionModel) -> Void)? = nil
    var onSection: ((ChartSectionModel) -> Void)? = nil
    @State private var zoom: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1

    private var aspect: CGFloat {
        guard let w = imageWidth, let h = imageHeight, h > 0 else { return 1.6 }
        return CGFloat(w) / CGFloat(h)
    }
    private func tierColor(_ id: String?) -> Color? { tiers.first { $0.id == id }.map { Color(hex: $0.color) } }

    var body: some View {
        GeometryReader { geo in
            let width = geo.size.width * min(6, max(1, zoom * pinch))
            let size = CGSize(width: width, height: width / aspect)
            ScrollView([.horizontal, .vertical]) {
                ZStack {
                    if let imageURL { AsyncImage(url: imageURL) { $0.resizable() } placeholder: { Theme.paper } } else { Theme.paper }
                    Canvas { ctx, size in draw(ctx, size) }
                }
                .frame(width: size.width, height: size.height)
                .contentShape(Rectangle())
                .gesture(SpatialTapGesture().onEnded { tap($0.location, size) })
            }
            .scrollIndicators(.hidden)
            .simultaneousGesture(MagnifyGesture().updating($pinch) { v, s, _ in s = v.magnification }.onEnded { zoom = min(6, max(1, zoom * $0.magnification)) })
            .overlay(alignment: .bottomTrailing) {
                HStack(spacing: 0) {
                    Button { withAnimation { zoom = max(1, zoom / 1.5) } } label: { Image(systemName: "minus").frame(width: 34, height: 30) }
                    Button { withAnimation { zoom = min(6, zoom * 1.5) } } label: { Image(systemName: "plus").frame(width: 34, height: 30) }
                }
                .buttonStyle(.plain).background(.thinMaterial, in: .capsule).padding(8)
                .accessibilityLabel(tr("Zoom"))
            }
        }
        .aspectRatio(aspect, contentMode: .fit)
        .accessibilityLabel(tr("Seating chart"))
    }

    private func pt(_ p: [Double], _ size: CGSize) -> CGPoint { CGPoint(x: p[0] * size.width, y: p[1] * size.height) }
    private func radius(_ size: CGSize) -> CGFloat { max(1.2, size.width / 1000 * 4) }

    private func draw(_ ctx: GraphicsContext, _ size: CGSize) {
        let r = radius(size)
        for s in sections {
            let tc = tierColor(s.tierId)
            let onSale = tc != nil || s.seats.contains { $0.tierId != nil }
            var poly = Path()
            if let first = s.points.first {
                poly.move(to: pt(first, size))
                for p in s.points.dropFirst() { poly.addLine(to: pt(p, size)) }
                poly.closeSubpath()
            }
            let c = tc ?? (onSale ? Color(hex: s.color) : .gray)
            ctx.fill(poly, with: .color(c.opacity(highlight == s.id ? 0.4 : (onSale ? 0.24 : 0.1))))
            ctx.stroke(poly, with: .color(c), style: StrokeStyle(lineWidth: highlight == s.id ? 3 : 1.5, dash: onSale ? [] : [5, 4]))
            for seat in s.seats {
                let center = CGPoint(x: seat.x * size.width, y: seat.y * size.height)
                let rect = CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2)
                if seat.taken {
                    ctx.fill(Path(ellipseIn: rect), with: .color(Color(white: 0.78)))
                } else if let sc = tierColor(seat.tierId) {
                    ctx.fill(Path(ellipseIn: rect), with: .color(sc))
                } else {
                    ctx.stroke(Path(ellipseIn: rect), with: .color(.gray.opacity(0.7)), lineWidth: 0.8)
                }
                if seat.accessible { ctx.stroke(Path(ellipseIn: rect), with: .color(Color(hex: "#1d4ed8")), lineWidth: 1.2) }
                if selected.contains(seat.id) { ctx.stroke(Path(ellipseIn: rect.insetBy(dx: -2, dy: -2)), with: .color(.primary), lineWidth: 2.2) }
            }
            let n = Double(max(1, s.points.count))
            let center = CGPoint(x: s.points.reduce(0) { $0 + $1[0] } / n * size.width, y: s.points.reduce(0) { $0 + $1[1] } / n * size.height)
            ctx.draw(Text(s.name).font(.system(size: max(9, min(16, size.width / 70)), weight: .bold)).foregroundStyle(.black), at: center)
        }
    }

    private func tap(_ p: CGPoint, _ size: CGSize) {
        let reach = max(radius(size) * 2, 10)
        var best: (ChartSeatModel, ChartSectionModel, CGFloat)?
        for s in sections {
            for seat in s.seats {
                let d = hypot(seat.x * size.width - p.x, seat.y * size.height - p.y)
                if d < reach, d < (best?.2 ?? .infinity) { best = (seat, s, d) }
            }
        }
        if let best, let onSeat { onSeat(best.0, best.1); return }
        let x = p.x / size.width, y = p.y / size.height
        if let s = sections.reversed().first(where: { inside(x, y, $0.points) }) { onSection?(s) }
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

// MARK: - Staff

/// The ticket sales block on an organization's page.
struct OrgTicketSalesSection: View {
    @Environment(AppModel.self) private var model
    let org: OrgDetail
    @State private var events: [TicketEventSummary] = []
    @State private var creating = false

    var body: some View {
        Group {
            if !events.isEmpty || (org.canTicket == true && !(org.venues ?? []).isEmpty) {
                Section {
                    ForEach(events) { e in
                        NavigationLink { TicketEventStaffView(eventId: e.id).paper() } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                HStack {
                                    Text(e.title).font(.barlow(.body, .semibold))
                                    Spacer()
                                    Kicker(ticketStatusLabel(e.status), color: e.status == "on_sale" ? Theme.going : .secondary, size: 10)
                                }
                                Text("\(e.startsAt.formatted(date: .abbreviated, time: .shortened)) · \(e.venueName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                                Text(e.capacity.map { tr("{0} of {1} sold", e.sold.formatted(), $0.formatted()) } ?? tr("{0} sold", e.sold.formatted())).font(.barlow(.caption))
                            }
                        }
                    }
                    if events.isEmpty { Text(tr("Sell tickets for games and events at your venues, priced by section.")).font(.barlow(.callout)).foregroundStyle(.secondary) }
                    if org.canTicket == true && !(org.venues ?? []).isEmpty { ActionRow(title: tr("Sell tickets"), symbol: "ticket") { creating = true } }
                } header: { SectionHeading(tr("Ticket sales")) }
                .listRowBackground(Theme.card)
            }
        }
        .task(id: org.id) { await load() }
        .sheet(isPresented: $creating, onDismiss: { Task { await load() } }) { NewTicketEventForm(org: org) }
    }

    private func load() async {
        guard !org.roles.isEmpty else { return }
        events = (try? await model.api.get("/orgs/\(org.id)/ticket-events")) ?? []
    }
}

private struct NewTicketEventForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let org: OrgDetail
    @State private var venueId = ""
    @State private var matchId = ""
    @State private var title = ""
    @State private var starts = Date.now.addingTimeInterval(7 * 86400)
    @State private var games: [TicketableMatch] = []
    @State private var error: String?
    @State private var created: TicketEventDetail?

    var body: some View {
        NavigationStack {
            Form {
                Picker(tr("Venue"), selection: $venueId) { ForEach(org.venues ?? []) { Text($0.name).tag($0.id) } }
                Picker(tr("For a league game"), selection: $matchId) {
                    Text(tr("No, a separate event")).tag("")
                    ForEach(games) { Text("\($0.title) · \($0.startsAt.formatted(date: .abbreviated, time: .shortened))").tag($0.id) }
                }
                TextField(matchId.isEmpty ? tr("Event name") : tr("The game’s teams"), text: $title)
                if matchId.isEmpty { DatePicker(tr("Starts"), selection: $starts) }
                ErrorBanner(message: error)
            }
            .paper()
            .navigationTitle(tr("Sell tickets"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Next: set prices")) {
                        Task {
                            do {
                                var body: JSONBody = ["venueId": .string(venueId)]
                                if !matchId.isEmpty { body["matchId"] = .string(matchId) } else { body["startsAt"] = .date(starts) }
                                if !title.isEmpty { body["title"] = .string(title) }
                                created = try await model.api.send("POST", "/orgs/\(org.id)/ticket-events", body: body)
                            } catch { self.error = error.userMessage }
                        }
                    }
                    .disabled(venueId.isEmpty || (matchId.isEmpty && title.isEmpty))
                }
            }
            .navigationDestination(item: $created) { e in TicketEventStaffView(eventId: e.id).paper() }
        }
        .task {
            venueId = org.venues?.first?.id ?? ""
            games = (try? await model.api.get("/orgs/\(org.id)/ticketable-matches")) ?? []
        }
    }
}

/// Staff view of a ticketed event: open or close sales, prices by section, sales and orders (at the organization's prices).
struct TicketEventStaffView: View {
    @Environment(AppModel.self) private var model
    let eventId: String
    @State private var event: TicketEventDetail?
    @State private var confirmRefundAll = false
    @State private var tiers: [EditTier] = []
    @State private var sectionTiers: [String: String] = [:]
    @State private var picked: String?
    @State private var dirty = false
    @State private var error: String?
    @State private var confirmCancel = false

    struct EditTier: Identifiable, Hashable { var id: String; var name: String; var price: String; var color: String; var kind: String = "seating"; var capacity: String = "" }
    @State private var admissionCap = ""

    var body: some View {
        List {
            if let e = event {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Kicker(ticketStatusLabel(e.status), color: e.status == "on_sale" ? Theme.going : .secondary, size: 11)
                        Text(e.title).font(Theme.display(26, relativeTo: .title2))
                        Text("\(e.startsAt.formatted(date: .complete, time: .shortened)) · \(e.venueName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                    }
                    HStack {
                        stat("\(e.sold.formatted())", e.capacity.map { tr("of {0} tickets sold", $0.formatted()) } ?? tr("tickets sold"))
                        stat(money(e.grossCents), tr("in ticket sales"))
                    }
                    if let pc = e.parkingCapacity, pc > 0 { stat("\((e.parkingSold ?? 0).formatted())", tr("of {0} parking passes sold", pc.formatted())) }
                    if e.canManage {
                        if e.status == "draft" || e.status == "closed" {
                            Button(e.status == "draft" ? tr("Put on sale") : tr("Reopen sales"), systemImage: "ticket") { setStatus("on_sale") }.disabled(dirty || !e.paymentsReady)
                        }
                        if e.status == "on_sale" { Button(tr("Close sales"), systemImage: "pause.circle") { setStatus("closed") } }
                        if e.status != "draft" && e.status != "cancelled" { Button(tr("Cancel event"), systemImage: "xmark.circle", role: .destructive) { confirmCancel = true } }
                        if !e.paymentsReady { Text(tr("Payments aren’t set up on this server yet, so tickets can’t go on sale.")).font(.barlow(.footnote)).foregroundStyle(.secondary) }
                    }
                    if e.status != "draft" {
                        ShareLink(item: model.webURL("t/\(e.code)")) { Label(tr("Share the sale page"), systemImage: "square.and.arrow.up") }
                    }
                    if e.canScan == true && e.status != "draft" {
                        NavigationLink { ScanTicketsView(eventId: e.id, title: e.title).paper() } label: {
                            Label(tr("Scan tickets") + (e.checkedIn.map { " · " + tr("{0} of {1} in", $0.formatted(), e.sold.formatted()) } ?? ""), systemImage: "qrcode.viewfinder")
                        }
                    }
                }
                .listRowBackground(Theme.card)

                Section {
                    ForEach($tiers) { $t in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Circle().fill(Color(hex: t.color)).frame(width: 12, height: 12)
                                if e.canManage {
                                    TextField(tr("Tier name"), text: $t.name).onChange(of: t.name) { dirty = true }
                                    Text("$")
                                    TextField("0.00", text: $t.price).keyboardType(.decimalPad).frame(width: 70).onChange(of: t.price) { dirty = true }
                                    Button { remove(t.id) } label: { Image(systemName: "minus.circle") }.buttonStyle(.borderless).accessibilityLabel(tr("Remove {0}", t.name))
                                } else {
                                    Text(t.name)
                                    Spacer()
                                    Text(money(cents(t.price) ?? 0))
                                }
                            }
                            if e.canManage {
                                HStack {
                                    Picker(tr("Kind"), selection: $t.kind) {
                                        if e.hasChart == true || t.kind == "seating" { Text(tr("Seating price")).tag("seating") }
                                        Text(tr("General admission")).tag("admission")
                                        Text(tr("Parking lot")).tag("parking")
                                    }
                                    .labelsHidden().onChange(of: t.kind) { dirty = true }
                                    if t.kind != "seating" {
                                        Spacer()
                                        TextField(t.kind == "parking" ? tr("Spaces") : tr("No limit"), text: $t.capacity).keyboardType(.numberPad).multilineTextAlignment(.trailing).frame(width: 90)
                                            .onChange(of: t.capacity) { dirty = true }
                                    }
                                }
                                .font(.barlow(.caption))
                            } else {
                                Text([kindLabel(t.kind), t.capacity.isEmpty ? nil : t.capacity].compactMap { $0 }.joined(separator: " · ")).font(.barlow(.caption)).foregroundStyle(.secondary)
                            }
                        }
                    }
                    if e.canManage {
                        if e.hasChart == true { ActionRow(title: tr("+ Seating price"), symbol: "plus") { addTier("seating") } }
                        ActionRow(title: tr("+ General admission"), symbol: "person.2") { addTier("admission") }
                        ActionRow(title: tr("+ Parking lot"), symbol: "car") { addTier("parking") }
                        if tiers.contains(where: { $0.kind == "admission" }) {
                            HStack {
                                Text(tr("Limit on all general admission")).font(.barlow(.callout))
                                Spacer()
                                TextField(tr("No limit"), text: $admissionCap).keyboardType(.numberPad).multilineTextAlignment(.trailing).frame(width: 90).onChange(of: admissionCap) { dirty = true }
                            }
                        }
                        if e.hasChart != true {
                            Button(tr("Save prices"), systemImage: "checkmark") { save() }.disabled(!dirty)
                            if dirty { Button(tr("Undo changes")) { reset(e) } }
                        }
                    }
                } header: { SectionHeading(tr("Tickets and parking")) } footer: {
                    if e.canManage { Text(tr("What you receive per ticket.")).font(.barlow(.footnote)) }
                }
                .listRowBackground(Theme.card)

                if e.hasChart == true {
                Section {
                    TicketChartView(sections: chartSections(e), tiers: chartTiers, imageURL: e.venue.imageUrl.flatMap(model.absolute), imageWidth: e.venue.imageWidth, imageHeight: e.venue.imageHeight, highlight: picked,
                                    onSeat: { _, s in picked = s.id }, onSection: { picked = $0.id })
                        .listRowInsets(EdgeInsets())
                    ForEach(e.venue.sections) { s in
                        if e.canManage {
                            Picker(selection: Binding(get: { sectionTiers[s.id] ?? "" }, set: { sectionTiers[s.id] = $0.isEmpty ? nil : $0; dirty = true })) {
                                Text(tr("Not on sale")).tag("")
                                ForEach(tiers.filter { $0.kind == "seating" }) { Text($0.name).tag($0.id) }
                            } label: {
                                Text(s.name).font(.barlow(.body, picked == s.id ? .bold : .regular))
                            }
                        } else {
                            HStack { Text(s.name); Spacer(); Text(tiers.first { $0.id == sectionTiers[s.id] }?.name ?? tr("Not on sale")).foregroundStyle(.secondary) }
                        }
                    }
                    if e.canManage {
                        Button(tr("Save prices"), systemImage: "checkmark") { save() }.disabled(!dirty)
                        if dirty { Button(tr("Undo changes")) { reset(e) } }
                    }
                } header: { SectionHeading(tr("Sections")) } footer: {
                    Text(tr("Single-seat prices are set on the web.")).font(.barlow(.footnote))
                }
                .listRowBackground(Theme.card)
                }

                if e.canManage {
                    Section {
                        Text(tr("We can order wristbands, badges, cards and lanyards for this event, printed with your design and with NFC chips if you’d like. Pay from your ticket payouts or by invoice.")).font(.barlow(.callout))
                        NavigationLink { SupplyRequestForm(event: e) { Task { await load() } }.paper() } label: {
                            Label(tr("Request wristbands or badges"), systemImage: "lanyardcard")
                        }
                        ForEach(e.supplyRequests ?? []) { r in
                            VStack(alignment: .leading, spacing: 2) {
                                HStack {
                                    Text("\(r.quantity.formatted()) \(Supplies.kindLabel(r.kind).lowercased())\(r.nfc ? " · NFC" : "")").font(.barlow(.body, .semibold))
                                    Spacer()
                                    Kicker(Supplies.statusLabel(r.status), color: r.status == "done" ? Theme.going : r.status == "cancelled" ? Theme.out : .secondary, size: 10)
                                }
                                Text(tr("needed by {0}", r.needBy)).font(.barlow(.caption)).foregroundStyle(.secondary)
                                if let n = r.staffNote, !n.isEmpty { Text(n).font(.barlow(.caption)) }
                            }
                        }
                    } header: { SectionHeading(tr("Wristbands, badges and NFC")) }
                    .listRowBackground(Theme.card)
                }

                if !e.sales.isEmpty {
                    Section {
                        ForEach(e.sales, id: \.name) { s in HStack { Text(s.name); Spacer(); Text(tr("{0} sold", s.sold)).foregroundStyle(.secondary); Text(money(s.priceCents)).bold() } }
                    } header: { SectionHeading(tr("Sales")) }
                    .listRowBackground(Theme.card)
                }
                Section {
                    ForEach(e.orders) { o in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack { Text(o.buyerName).font(.barlow(.body, .semibold)); Spacer(); Text(money(o.priceCents)).bold() }
                            Text("\(o.buyerEmail) · \(trn(o.count, "1 ticket", "{0} tickets")) · \(ticketStatusLabel(o.status))").font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                        .swipeActions { if e.canManage && o.status == "paid" { Button(tr("Refund")) { post("/ticket-events/orders/\(o.id)/refund") }.tint(Theme.out) } }
                    }
                    if e.canManage && e.status == "cancelled" && e.orders.contains(where: { $0.status == "paid" }) {
                        Button(tr("Refund everyone"), role: .destructive) { confirmRefundAll = true }
                    }
                    if e.orders.isEmpty { Text(tr("No orders yet.")).foregroundStyle(.secondary) }
                } header: { SectionHeading(tr("Orders")) }
                .listRowBackground(Theme.card)
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(event?.title ?? tr("Ticket sales"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .confirmationDialog(tr("Cancel {0}? Every buyer is emailed, and nothing is paid out to you for it. Then refund the orders here.", event?.title ?? ""), isPresented: $confirmCancel, titleVisibility: .visible) {
            Button(tr("Cancel event"), role: .destructive) { setStatus("cancelled") }
        }
        .confirmationDialog(tr("Refund every paid order for {0}?", event?.title ?? ""), isPresented: $confirmRefundAll, titleVisibility: .visible) {
            Button(tr("Refund everyone"), role: .destructive) { post("/ticket-events/\(eventId)/refund-all") }
        }
    }

    private var chartTiers: [TicketTier] { tiers.filter { $0.kind == "seating" }.map { TicketTier(id: $0.id, name: $0.name, priceCents: cents($0.price) ?? 0, color: $0.color) } }
    private func kindLabel(_ k: String) -> String { k == "parking" ? tr("Parking lot") : k == "admission" ? tr("General admission") : tr("Seating price") }
    private func chartSections(_ e: TicketEventDetail) -> [ChartSectionModel] {
        e.venue.sections.map { s in
            let st = sectionTiers[s.id]
            return ChartSectionModel(id: s.id, name: s.name, kind: s.kind, color: s.color, points: s.points, tierId: st, seats: s.seats.map { x in
                let t: String? = e.seatTiers.keys.contains(x.id) ? (e.seatTiers[x.id] ?? nil) : st
                return ChartSeatModel(id: x.id, row: x.row, seat: x.seat, x: x.x, y: x.y, accessible: x.accessible, tierId: t, taken: false)
            })
        }
    }
    private func stat(_ n: String, _ label: String) -> some View {
        VStack(alignment: .leading) { Text(n).font(Theme.display(24, relativeTo: .title3)); Text(label).font(.barlow(.caption)).foregroundStyle(.secondary) }.frame(maxWidth: .infinity, alignment: .leading)
    }
    private func cents(_ s: String) -> Int? {
        moneyCents(s)
    }
    private func reset(_ e: TicketEventDetail) {
        tiers = e.tiers.map { EditTier(id: $0.id, name: $0.name, price: String(format: "%.2f", Double($0.priceCents) / 100), color: $0.color, kind: $0.kind, capacity: $0.capacity.map(String.init) ?? "") }
        admissionCap = e.admissionCapacity.map(String.init) ?? ""
        sectionTiers = e.sectionTiers
        dirty = false
    }
    private let palette = ["#2f6fde", "#e0592a", "#1f9d6b", "#8a4fd8", "#d4a017", "#d63c6a", "#3aa6b9", "#6b7280"]
    private func addTier(_ kind: String) {
        let lots = tiers.filter { $0.kind == "parking" }.count
        let name = kind == "parking" ? tr("Lot {0}", String(UnicodeScalar(65 + lots).map(Character.init) ?? "A")) : kind == "admission" ? (tiers.contains { $0.kind == "admission" } ? tr("Child") : tr("Adult")) : (tiers.contains { $0.kind == "seating" } ? tr("Tier {0}", tiers.count + 1) : tr("General"))
        tiers.append(EditTier(id: "new\(Int(Date.now.timeIntervalSince1970 * 1000))", name: name, price: kind == "parking" ? "10.00" : "20.00", color: palette[tiers.count % palette.count], kind: kind, capacity: kind == "parking" ? "100" : ""))
        dirty = true
    }
    private func remove(_ id: String) {
        tiers.removeAll { $0.id == id }
        sectionTiers = sectionTiers.filter { $0.value != id }
        dirty = true
    }

    private func load() async {
        do {
            let e: TicketEventDetail = try await model.api.get("/ticket-events/\(eventId)")
            event = e
            if !dirty { reset(e) }
            error = nil
        } catch { self.error = error.userMessage }
    }
    private func save() {
        guard let e = event else { return }
        if let bad = tiers.first(where: { $0.name.trimmingCharacters(in: .whitespaces).isEmpty || cents($0.price) == nil }) {
            error = tr("Check the name and price of {0}.", bad.name.isEmpty ? tr("a tier") : bad.name); return
        }
        if let lot = tiers.first(where: { $0.kind == "parking" && (Int($0.capacity) ?? 0) < 1 }) { error = tr("Say how many cars {0} holds.", lot.name); return }
        // Seat-level prices set on the web stay as they are (only for tiers that are kept).
        let kept = Set(tiers.map(\.id))
        var seats: [String: JSONValue] = [:]
        for (seat, tier) in e.seatTiers where tier == nil || kept.contains(tier!) { seats[seat] = tier.map { .string($0) } ?? .null }
        let body: JSONBody = [
            "tiers": .array(tiers.map { t in
                .object(["key": .string(t.id), "name": .string(t.name.trimmingCharacters(in: .whitespaces)), "priceCents": .int(cents(t.price) ?? 0), "color": .string(t.color), "kind": .string(t.kind),
                         "capacity": t.kind == "seating" ? .null : (Int(t.capacity).map { .int($0) } ?? .null)])
            }),
            "sections": .object(sectionTiers.mapValues { .string($0) }),
            "seats": .object(seats)
        ]
        let capChanged = admissionCap != (e.admissionCapacity.map(String.init) ?? "")
        Task {
            do {
                if capChanged { let _: TicketEventDetail = try await model.api.send("PATCH", "/ticket-events/\(eventId)", body: ["admissionCapacity": Int(admissionCap).map { JSONValue.int($0) } ?? .null] as JSONBody) }
                let updated: TicketEventDetail = try await model.api.send("PUT", "/ticket-events/\(eventId)/pricing", body: body)
                event = updated
                reset(updated)
                error = nil
            } catch { self.error = error.userMessage }
        }
    }
    /// Refunds: the card gets the money back and the tickets stop working.
    private func post(_ path: String) {
        Task {
            do {
                event = try await model.api.send("POST", path)
                error = nil
            } catch { self.error = error.userMessage }
        }
    }

    private func setStatus(_ s: String) {
        Task {
            do {
                event = try await model.api.send("PATCH", "/ticket-events/\(eventId)", body: ["status": JSONValue.string(s)])
                error = nil
            } catch { self.error = error.userMessage }
        }
    }
}

// MARK: - Buying

/// Me → Tickets: events on sale, and the tickets you've bought.
struct TicketsView: View {
    @Environment(AppModel.self) private var model
    @State private var onSale: [TicketEventSummary] = []
    @State private var orders: [TicketOrder] = []
    @State private var error: String?

    var body: some View {
        List {
            if !orders.isEmpty {
                Section {
                    ForEach(orders) { o in
                        NavigationLink { TicketOrderView(order: o).paper() } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(o.eventTitle).font(.barlow(.body, .semibold))
                                Text("\(o.startsAt.formatted(date: .abbreviated, time: .shortened)) · \(o.venueName) · \(trn(o.items.count, "1 ticket", "{0} tickets"))").font(.barlow(.caption)).foregroundStyle(.secondary)
                                if o.status != "paid" { Kicker(ticketStatusLabel(o.status), color: .secondary, size: 10) }
                            }
                        }
                    }
                } header: { SectionHeading(tr("Your tickets")) }
                .listRowBackground(Theme.card)
            }
            Section {
                ForEach(onSale) { e in
                    NavigationLink { BuyTicketsView(code: e.code).paper() } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Kicker(e.orgName, color: Theme.cone, size: 10)
                            Text(e.title).font(.barlow(.body, .semibold))
                            Text("\(e.startsAt.formatted(date: .abbreviated, time: .shortened)) · \(e.venueName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                        }
                    }
                }
                if onSale.isEmpty { Text(tr("No tickets on sale right now.")).foregroundStyle(.secondary) }
            } header: { SectionHeading(tr("On sale")) }
            .listRowBackground(Theme.card)
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(tr("Tickets"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do {
            async let a: [TicketEventSummary] = model.api.get("/public/tickets")
            async let b: [TicketOrder] = model.api.get("/me/ticket-orders")
            (onSale, orders) = try await (a, b)
            error = nil
        } catch { self.error = error.userMessage }
    }
}

/// Pick seats (or general-admission spots) and pay. Prices shown are totals with all fees in.
struct BuyTicketsView: View {
    @Environment(AppModel.self) private var model
    let code: String
    @State private var event: PublicTicketEvent?
    @State private var seats: Set<String> = []
    @State private var ga: [String: Int] = [:]
    /// General admission and parking bought by count: tier id → how many.
    @State private var qty: [String: Int] = [:]
    @State private var name = ""
    @State private var email = ""
    @State private var error: String?
    @State private var busy = false
    @State private var checkout: CheckoutPage?
    @State private var done: TicketOrder?

    nonisolated struct CheckoutPage: Identifiable, Hashable { let id: String; let url: URL }

    var body: some View {
        List {
            if let e = event {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Kicker(e.orgName, color: Theme.cone, size: 11)
                        Text(e.title).font(Theme.display(26, relativeTo: .title2))
                        Text("\(e.startsAt.formatted(date: .complete, time: .shortened)) · \(e.venueName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                        if let d = e.description { Text(d).font(.barlow(.callout)).padding(.top, 4) }
                    }
                    if !e.onSale { Text(e.status == "cancelled" ? tr("This event was cancelled.") : tr("Tickets aren’t on sale right now.")).font(.barlow(.body, .semibold)) }
                }
                .listRowBackground(Theme.card)

                let admission = e.tiers.filter { $0.kind == "admission" }
                let parking = e.tiers.filter { $0.kind == "parking" }
                if !admission.isEmpty {
                    Section {
                        ForEach(admission) { t in typeStepper(t, e, isCar: false) }
                    } header: { SectionHeading(tr("Tickets")) }
                    .listRowBackground(Theme.card)
                }
                if e.sections.contains(where: { $0.tierId != nil || $0.seats.contains { $0.tierId != nil } }) {
                Section {
                    ScrollView(.horizontal) {
                        HStack {
                            ForEach(e.tiers.filter { $0.kind == "seating" }) { t in Label { Text("\(t.name) · \(t.priceCents > 0 ? money(t.priceCents) : tr("Free"))") } icon: { Circle().fill(Color(hex: t.color)).frame(width: 10, height: 10) }.font(.barlow(.caption)) }
                        }
                    }
                    TicketChartView(sections: e.chartSections, tiers: e.tiers.filter { $0.kind == "seating" }, imageURL: e.imageUrl.flatMap(model.absolute), imageWidth: e.imageWidth, imageHeight: e.imageHeight, selected: seats,
                                    onSeat: { seat, _ in toggle(seat, e) }, onSection: { s in if s.kind == "ga", s.tierId != nil, (ga[s.id] ?? 0) == 0 { setGa(s.id, 1, e) } })
                        .listRowInsets(EdgeInsets())
                    ForEach(e.sections.filter { $0.isGA && $0.tierId != nil }) { s in
                        Stepper(value: Binding(get: { ga[s.id] ?? 0 }, set: { setGa(s.id, $0, e) }), in: 0...max(0, s.available)) {
                            VStack(alignment: .leading) {
                                Text(s.name).font(.barlow(.body, .semibold))
                                Text("\(tr("General admission · {0}", price(s.tierId, e))) · \(s.available > 0 ? tr("{0} left", s.available) : tr("Sold out"))").font(.barlow(.caption)).foregroundStyle(.secondary)
                                if (ga[s.id] ?? 0) > 0 { Text(trn(ga[s.id] ?? 0, "1 ticket", "{0} tickets")).font(.barlow(.caption, .bold)) }
                            }
                        }
                        .disabled(!e.onSale)
                    }
                } header: { SectionHeading(tr("Pick your seats")) } footer: {
                    Text(tr("Tap seats to pick them. General admission areas are below.")).font(.barlow(.footnote))
                }
                .listRowBackground(Theme.card)

                }
                if !parking.isEmpty {
                    Section {
                        ForEach(parking) { t in typeStepper(t, e, isCar: true) }
                    } header: { SectionHeading(tr("Parking")) } footer: {
                        Text(tr("One pass per vehicle. You can buy parking on its own.")).font(.barlow(.footnote))
                    }
                    .listRowBackground(Theme.card)
                }

                Section {
                    ForEach(lines(e), id: \.0) { l in HStack { VStack(alignment: .leading) { Text(l.1); Text(l.2).font(.barlow(.caption)).foregroundStyle(.secondary) }; Spacer(); Text(l.3 > 0 ? money(l.3) : tr("Free")).bold() } }
                    if count + cars == 0 { Text(tr("Nothing picked yet.")).foregroundStyle(.secondary) } else {
                        HStack { Text(tr("Total")).bold(); Spacer(); Text(money(total(e))).bold() }
                        TextField(tr("Name"), text: $name).textContentType(.name)
                        TextField(tr("Email for your tickets"), text: $email).textContentType(.emailAddress).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                        Button(busy ? tr("One moment…") : (total(e) > 0 ? tr("Continue to payment") : tr("Get tickets"))) { buy(e) }
                            .bold().disabled(!e.onSale || busy || name.isEmpty || email.isEmpty)
                    }
                } header: { SectionHeading(tr("Your tickets")) } footer: {
                    Text("\(tr("Includes all fees.")) \(tr("We hold your tickets for {0} minutes while you pay.", 30))").font(.barlow(.footnote))
                }
                .listRowBackground(Theme.card)
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .navigationTitle(event?.title ?? tr("Tickets"))
        .navigationBarTitleDisplayMode(.inline)
        .reportMenu(event.flatMap { model.user == nil ? nil : ReportTarget(kind: "ticket_event", targetId: code, name: $0.title) })
        .task {
            name = model.user?.name ?? ""
            email = model.user?.email ?? ""
            await load()
        }
        .sheet(item: $checkout, onDismiss: { Task { await afterCheckout() } }) { SafariView(url: $0.url).ignoresSafeArea() }
        .navigationDestination(item: $done) { TicketOrderView(order: $0).paper() }
    }

    private var count: Int { seats.count + ga.values.reduce(0, +) + (event?.tiers ?? []).filter { $0.kind == "admission" }.reduce(0) { $0 + (qty[$1.id] ?? 0) } }
    private var cars: Int { (event?.tiers ?? []).filter { $0.kind == "parking" }.reduce(0) { $0 + (qty[$1.id] ?? 0) } }

    @ViewBuilder private func typeStepper(_ t: TicketTier, _ e: PublicTicketEvent, isCar: Bool) -> some View {
        Stepper(value: Binding(get: { qty[t.id] ?? 0 }, set: { setQty(t, $0, e) }), in: 0...e.maxPerOrder) {
            HStack(spacing: 8) {
                Circle().fill(Color(hex: t.color)).frame(width: 10, height: 10)
                VStack(alignment: .leading) {
                    Text(t.name).font(.barlow(.body, .semibold))
                    Text([t.priceCents > 0 ? money(t.priceCents) : tr("Free"), t.available.map { $0 > 0 ? tr("{0} left", $0) : tr("Sold out") }].compactMap { $0 }.joined(separator: " · "))
                        .font(.barlow(.caption)).foregroundStyle(.secondary)
                    if let d = t.description { Text(d).font(.barlow(.caption)).foregroundStyle(.secondary) }
                    if let n = qty[t.id], n > 0 { Text(isCar ? trn(n, "1 parking pass", "{0} parking passes") : trn(n, "1 ticket", "{0} tickets")).font(.barlow(.caption, .bold)) }
                }
            }
        }
        .disabled(!e.onSale || t.available == 0 && (qty[t.id] ?? 0) == 0)
    }

    /// How many of an admission or parking type, within what's left and the per-order limit.
    private func setQty(_ t: TicketTier, _ n: Int, _ e: PublicTicketEvent) {
        error = nil
        let others = (t.kind == "parking" ? cars : count) - (qty[t.id] ?? 0)
        var top = e.maxPerOrder - others
        if let a = t.available { top = min(top, a) }
        if t.kind == "admission", let left = e.admissionLeft {
            let mine = e.tiers.filter { $0.kind == "admission" }.reduce(0) { $0 + (qty[$1.id] ?? 0) } - (qty[t.id] ?? 0)
            top = min(top, left - mine)
        }
        qty[t.id] = max(0, min(n, top))
    }
    private func price(_ tierId: String?, _ e: PublicTicketEvent) -> String {
        let c = e.tiers.first { $0.id == tierId }?.priceCents ?? 0
        return c > 0 ? money(c) : tr("Free")
    }
    private func lines(_ e: PublicTicketEvent) -> [(String, String, String, Int)] {
        var out: [(String, String, String, Int)] = []
        for s in e.sections {
            for x in s.seats where seats.contains(x.id) {
                if let t = e.tiers.first(where: { $0.id == x.tierId }) { out.append((x.id, tr("{0} · Row {1}, seat {2}", s.name, x.row, x.seat), t.name, t.priceCents)) }
            }
            if let n = ga[s.id], n > 0, let t = e.tiers.first(where: { $0.id == s.tierId }) {
                out.append((s.id, n == 1 ? tr("{0} · General admission", s.name) : tr("{0} · General admission × {1}", s.name, n), t.name, t.priceCents * n))
            }
        }
        for t in e.tiers where t.kind != "seating" {
            guard let n = qty[t.id], n > 0 else { continue }
            let name = t.kind == "parking" ? tr("Parking · {0}", t.name) : tr("General admission · {0}", t.name)
            out.append((t.id, n == 1 ? name : "\(name) × \(n)", t.description ?? "", t.priceCents * n))
        }
        return out
    }
    private func total(_ e: PublicTicketEvent) -> Int { lines(e).reduce(0) { $0 + $1.3 } }

    private func toggle(_ seat: ChartSeatModel, _ e: PublicTicketEvent) {
        error = nil
        guard e.onSale, !seat.taken, seat.tierId != nil else { return }
        if seats.contains(seat.id) { seats.remove(seat.id) }
        else if count >= e.maxPerOrder { error = tr("You can buy up to {0} tickets at a time.", e.maxPerOrder) }
        else { seats.insert(seat.id) }
    }
    private func setGa(_ id: String, _ n: Int, _ e: PublicTicketEvent) {
        guard let s = e.sections.first(where: { $0.id == id }) else { return }
        let others = count - (ga[id] ?? 0)
        ga[id] = max(0, min(n, s.available, e.maxPerOrder - others))
    }

    private func load() async {
        do {
            let e: PublicTicketEvent = try await model.api.get("/public/tickets/\(code)")
            event = e
            let open = Set(e.sections.flatMap { s in s.seats.filter { !$0.taken && $0.tierId != nil }.map(\.id) })
            seats = seats.intersection(open)
            error = nil
        } catch { self.error = error.userMessage }
    }

    @State private var placed: PlacedOrder?

    private func buy(_ e: PublicTicketEvent) {
        busy = true
        error = nil
        let body: JSONBody = [
            "seats": .array(seats.map { .string($0) }),
            "ga": .array(ga.filter { $0.value > 0 }.map { .object(["sectionId": .string($0.key), "qty": .int($0.value)]) }),
            "types": .array(qty.filter { $0.value > 0 }.map { .object(["tierId": .string($0.key), "qty": .int($0.value)]) }),
            "name": .string(name),
            "email": .string(email)
        ]
        Task {
            defer { busy = false }
            do {
                let p: PlacedOrder = try await model.api.send("POST", "/public/tickets/\(code)/orders", body: body)
                placed = p
                if p.status == "paid" { await afterCheckout() }
                else if let url = URL(string: p.url) { checkout = CheckoutPage(id: p.orderId, url: url) }
            } catch {
                self.error = error.userMessage
                if (error as? APIError)?.status == 409 { await load() }
            }
        }
    }

    /// Back from Stripe (or paid at once): show the order if it went through, else let the seats go.
    private func afterCheckout() async {
        guard let p = placed else { return }
        let path = "/public/ticket-orders/\(p.orderId)?token=\(p.token.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")"
        // The server asks Stripe directly, so a slow webhook can't make a paid order look unpaid.
        let o: TicketOrder? = try? await model.api.send("POST", path, body: [String: String]())
        if let o, o.status == "paid" { seats = []; ga = [:]; qty = [:]; done = o; placed = nil; await load(); return }
        // Still unpaid: the buyer closed checkout. The server checks Stripe again before letting the seats go.
        if o?.status == "pending", let c: TicketOrder = try? await model.api.send("DELETE", path), c.status == "paid" {
            seats = []; ga = [:]; qty = [:]; done = c; placed = nil; await load(); return
        }
        placed = nil
        await load()
    }
}

/// An order: each ticket with its QR code and wallet buttons, and what was paid.
struct TicketOrderView: View {
    @Environment(AppModel.self) private var model
    let order: TicketOrder
    @State private var current: TicketOrder?
    @State private var sent: String?

    private var o: TicketOrder { current ?? order }

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    Kicker(o.orgName, color: Theme.cone, size: 11)
                    Text(o.eventTitle).font(Theme.display(26, relativeTo: .title2))
                    Text("\(o.startsAt.formatted(date: .complete, time: .shortened)) · \(o.venueName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                }
                if o.status == "paid" {
                    Label(tr("Your tickets are on their way to {0}.", o.buyerEmail), systemImage: "checkmark.seal.fill").foregroundStyle(Theme.going)
                } else {
                    Text(ticketStatusLabel(o.status)).bold()
                }
            }
            .listRowBackground(Theme.card)

            let tickets = o.items.filter { $0.qr != nil }
            if !tickets.isEmpty {
                Section {
                    ForEach(tickets) { TicketCard(order: o, item: $0) }
                } header: { SectionHeading(trn(tickets.count, "1 ticket", "{0} tickets")) } footer: {
                    Text(tr("Each ticket gets one person in, once. Keep your QR code private: whoever shows it first gets in.")).font(.barlow(.footnote))
                }
                .listRowBackground(Theme.card)
                Section {
                    if let pdf = o.pdfUrl, let url = model.absolute(pdf) { Link(destination: url) { Label(tr("Download PDF"), systemImage: "doc.richtext") } }
                    Button(tr("Email them again"), systemImage: "envelope") { resend() }
                    if let sent { Text(sent).font(.barlow(.caption)).foregroundStyle(.secondary) }
                }
                .listRowBackground(Theme.card)
            }

            Section {
                ForEach(o.items) { i in HStack { VStack(alignment: .leading) { Text(i.label); Text(i.tierName).font(.barlow(.caption)).foregroundStyle(.secondary) }; Spacer(); Text(i.priceCents > 0 ? money(i.priceCents) : tr("Free")) } }
                HStack { Text(tr("Total")).bold(); Spacer(); Text(money(o.totalCents)).bold() }
            } header: { SectionHeading(tr("Order for {0}", o.buyerName)) }
            .listRowBackground(Theme.card)
        }
        .navigationTitle(tr("Your tickets"))
        .navigationBarTitleDisplayMode(.inline)
        .task { current = try? await model.api.get("/public/ticket-orders/\(order.id)") }
    }

    private func resend() {
        Task {
            do {
                let _: [String: Bool] = try await model.api.send("POST", "/public/ticket-orders/\(o.id)/resend", body: [String: String]())
                sent = tr("Sent again to {0}.", o.buyerEmail)
            } catch { sent = error.userMessage }
        }
    }
}

/// One ticket: what it's for, its QR code (made on the phone, so it shows offline), and wallet buttons.
private struct TicketCard: View {
    @Environment(AppModel.self) private var model
    let order: TicketOrder
    let item: TicketOrder.Item
    @State private var pass: PKPass?
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 16) {
                        if item.kind == "parking" {
                            cell(tr("Parking pass"), item.sectionName)
                        } else {
                            cell(item.row == nil ? tr("Ticket") : tr("Section"), item.sectionName)
                            if let row = item.row, let seat = item.seat {
                                cell(tr("Row"), row)
                                cell(tr("Seat"), seat)
                            }
                        }
                    }
                    if item.kind != "parking" && item.row == nil { Text(tr("General admission")).font(.barlow(.caption, .semibold)) }
                    Text("\(item.tierName) · \(order.buyerName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                    if item.checkedInAt != nil { Kicker(tr("Checked in"), color: Theme.going, size: 10) }
                }
                Spacer(minLength: 0)
                if let qr = item.qr, let image = QRImage.make(qr) {
                    VStack(spacing: 2) {
                        Image(uiImage: image).interpolation(.none).resizable().frame(width: 150, height: 150)
                            .padding(6).background(.white, in: .rect(cornerRadius: 8))
                            .accessibilityLabel(tr("QR code"))
                        Text(item.id.suffix(8).uppercased()).font(.barlow(.caption2)).foregroundStyle(.secondary)
                    }
                }
            }
            HStack {
                if let pass { AddPassToWalletButton([pass]) { _ in }.frame(width: 180, height: 44).addPassToWalletButtonStyle(.blackOutline) }
                if let g = item.googleWalletUrl, let url = URL(string: g) { Link(tr("Add to Google Wallet"), destination: url).font(.barlow(.caption, .bold)) }
            }
            ErrorBanner(message: error)
        }
        .padding(.vertical, 6)
        .task(id: item.appleWalletUrl) { await loadPass() }
    }

    private func cell(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(label.uppercased()).font(.barlow(.caption2, .bold)).foregroundStyle(.secondary)
            Text(value).font(Theme.display(24, relativeTo: .title3))
        }
    }

    /// Fetch the signed pass so the Add to Apple Wallet button can show it.
    private func loadPass() async {
        guard let url = item.appleWalletUrl, PKAddPassesViewController.canAddPasses() else { return }
        let path = url.hasPrefix("/api/v1") ? String(url.dropFirst("/api/v1".count)) : url
        do { pass = try PKPass(data: try await model.api.data(path)) } catch { self.error = error.userMessage }
    }
}

/// QR codes drawn on the phone with Core Image.
enum QRImage {
    static func make(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let out = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 10, y: 10)),
              let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}

/// Stripe Checkout in an in-app browser sheet.
struct SafariView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ vc: SFSafariViewController, context: Context) {}
}

/// Ask Somos Sports to order wristbands, badges, cards or lanyards for an event. Every field but notes is required.
struct SupplyRequestForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let event: TicketEventDetail
    let onSent: () -> Void
    @State private var kind = "wristband"
    @State private var material = "not_sure"
    @State private var nfc = false
    @State private var quantity = ""
    @State private var needBy = Date.now
    @State private var design = ""
    @State private var shipName = ""
    @State private var shipAddress = ""
    @State private var contactName = ""
    @State private var contactEmail = ""
    @State private var contactPhone = ""
    @State private var billing = "payout"
    @State private var notes = ""
    @State private var busy = false
    @State private var error: String?
    @State private var started = false

    private var ready: Bool {
        Int(quantity).map { $0 > 0 } == true && [design, shipName, shipAddress, contactName, contactEmail, contactPhone].allSatisfy { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    var body: some View {
        Form {
            Section {
                Text(tr("Tell us what you need and we’ll order it for you: printed with your design, with NFC chips if you’d like, shipped to you before the event. We’ll reply with a quote before ordering anything.")).font(.barlow(.callout))
                VStack(alignment: .leading, spacing: 2) {
                    Text(event.title).font(.barlow(.body, .semibold))
                    Text("\(event.startsAt.formatted(date: .abbreviated, time: .shortened)) · \(event.venueName)").font(.barlow(.caption)).foregroundStyle(.secondary)
                    Text(event.capacity.map { tr("{0} of {1} tickets sold", event.sold.formatted(), $0.formatted()) } ?? tr("{0} tickets sold", event.sold.formatted())).font(.barlow(.caption)).foregroundStyle(.secondary)
                    Text(tr("These details are sent with your request.")).font(.barlow(.caption)).foregroundStyle(.secondary)
                }
            }
            .listRowBackground(Theme.card)
            Section {
                Picker(tr("What you need"), selection: $kind) { ForEach(Supplies.kinds, id: \.self) { Text(Supplies.kindLabel($0)).tag($0) } }
                    .onChange(of: kind) { if !Supplies.materials(kind).contains(material) { material = "not_sure" } }
                Picker(tr("Material"), selection: $material) { ForEach(Supplies.materials(kind), id: \.self) { Text(Supplies.materialLabel($0)).tag($0) } }
                TextField(tr("How many"), text: $quantity).keyboardType(.numberPad)
                DatePicker(tr("Needed by"), selection: $needBy, in: Calendar.current.startOfDay(for: .now)..., displayedComponents: .date)
                if kind != "lanyard" { Toggle(tr("NFC chip, so they can be tapped at the gate"), isOn: $nfc) }
                TextField(tr("Colors, your logo, and any text to print, e.g. the event name and date"), text: $design, axis: .vertical).lineLimit(2...5)
            } header: { SectionHeading(tr("What you need")) } footer: { Text(tr("We’ll ask for your logo file when we reply.")).font(.barlow(.footnote)) }
            .listRowBackground(Theme.card)
            Section {
                TextField(tr("Ship to (name or organization)"), text: $shipName)
                TextField(tr("Shipping address"), text: $shipAddress, axis: .vertical).lineLimit(2...4).textContentType(.fullStreetAddress)
            } header: { SectionHeading(tr("Shipping")) }
            .listRowBackground(Theme.card)
            Section {
                TextField(tr("Name"), text: $contactName).textContentType(.name)
                TextField(tr("Email"), text: $contactEmail).textContentType(.emailAddress).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                TextField(tr("Phone"), text: $contactPhone).textContentType(.telephoneNumber).keyboardType(.phonePad)
            } header: { SectionHeading(tr("Contact")) }
            .listRowBackground(Theme.card)
            Section {
                Picker(tr("Paying"), selection: $billing) {
                    Text(tr("Take it out of this event’s ticket payouts")).tag("payout")
                    Text(tr("Send us an invoice")).tag("invoice")
                }
                .pickerStyle(.inline).labelsHidden()
            } header: { SectionHeading(tr("Paying")) }
            .listRowBackground(Theme.card)
            Section {
                TextField(tr("Anything else (optional)"), text: $notes, axis: .vertical).lineLimit(2...5)
                ErrorBanner(message: error)
                Button(tr("Send request")) { Task { await send() } }.disabled(!ready || busy)
            }
            .listRowBackground(Theme.card)
        }
        .scrollContentBackground(.hidden)
        .navigationTitle(tr("Wristbands and badges"))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            guard !started else { return }
            started = true
            quantity = (event.capacity ?? event.sold).map { $0 > 0 ? String($0) : "" } ?? ""
            let before = Calendar.current.date(byAdding: .day, value: -3, to: event.startsAt) ?? event.startsAt
            needBy = max(before, .now)
            shipName = event.orgName
            contactName = model.user?.name ?? ""
            contactEmail = model.user?.email ?? ""
        }
    }

    private func send() async {
        busy = true
        defer { busy = false }
        let day = DateFormatter()
        day.calendar = Calendar(identifier: .gregorian)
        day.locale = Locale(identifier: "en_US_POSIX")
        day.dateFormat = "yyyy-MM-dd"
        let body: JSONBody = [
            "kind": .string(kind), "material": .string(material), "nfc": .bool(nfc && kind != "lanyard"), "quantity": .int(Int(quantity) ?? 0),
            "needBy": .string(day.string(from: needBy)), "design": .string(design), "shipName": .string(shipName), "shipAddress": .string(shipAddress),
            "contactName": .string(contactName), "contactEmail": .string(contactEmail), "contactPhone": .string(contactPhone), "billing": .string(billing), "notes": .string(notes)
        ]
        do {
            try await model.api.send("POST", "/ticket-events/\(event.id)/supplies", body: body)
            onSent()
            dismiss()
        } catch { self.error = error.userMessage }
    }
}
