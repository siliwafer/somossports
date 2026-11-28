import SwiftUI

/// Today: what's on for you and your family, who's live, what needs you
/// (RSVPs, payments, forms, requests), games you ref, and when to leave.
/// In organizer mode it shows the organization's day instead.
struct TodayView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        NavigationStack {
            Group {
                if !model.orgMode.isEmpty {
                    OrgTodayView(orgId: model.orgMode)
                        .toolbar { ToolbarItem(placement: .topBarTrailing) { OrgModeMenu() } }
                } else {
                    PersonalToday()
                }
            }
            .paper()
            .navigationDestination(for: EventRoute.self) { EventDetailView(eventId: $0.id).paper() }
            .navigationDestination(for: VideoRoute.self) { GameVideoView(eventId: $0.eventId).paper() }
            .navigationDestination(for: RefRoute.self) { _ in RefsView() }
            .navigationDestination(for: FormRoute.self) { FormFillView(formId: $0.formId, playerId: $0.playerId).paper() }
            .navigationDestination(for: PaymentsRoute.self) { _ in PaymentsView().paper() }
        }
    }
}

private struct PersonalToday: View {
    @Environment(AppModel.self) private var model
    @State private var today: TodayResponse?
    @State private var error: String?
    @State private var kid = ""
    @State private var drives: [String: DriveTime?] = [:]
    @State private var locating = false
    @State private var location = OneShotLocation()
    @AppStorage("hideSetup") private var hideSetup = false
    @State private var showNeeds = false
    /// Answers given from the cards, until the next refresh brings them back from the server.
    @State private var rsvps: [String: RsvpStatus] = [:]

    /// RSVPs, payments, forms and requests waiting on you, for the kid picked above.
    private var needs: [NeedsAnswer] { model.needs.filter { kid.isEmpty || $0.playerId == nil || $0.playerId == kid } }

    private var dateKicker: String {
        let d = Date.now
        return "\(d.formatted(.dateTime.locale(L10n.locale).weekday(.abbreviated))) · \(d.formatted(.dateTime.locale(L10n.locale).month(.abbreviated).day()))"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                PageHeader(tr("Today"), kicker: dateKicker) {
                    OrgModeMenu(inHeader: true)
                    HeaderButton(symbol: "tray", label: tr("Needs you"), badge: needs.count) { showNeeds = true }
                }
                if let t = today {
                    content(t)
                } else if error == nil {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
                }
                ErrorBanner(message: error)
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 24)
        }
        .toolbar(.hidden, for: .navigationBar)
        .sheet(isPresented: $showNeeds, onDismiss: { Task { await load() } }) { NeedsSheet(kid: kid) }
        .refreshable { await load() }
        .task { await load(); while !Task.isCancelled { try? await Task.sleep(for: .seconds(30)); await load() } }
    }

    @ViewBuilder private func content(_ t: TodayResponse) -> some View {
        if t.kids.count > 1 {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    KidChip(name: tr("Everyone"), color: nil, on: kid.isEmpty) { kid = "" }
                    ForEach(t.kids) { k in KidChip(name: k.firstName, color: k.color, on: kid == k.id) { kid = kid == k.id ? "" : k.id } }
                }
                .padding(.horizontal, 16)
            }
            .padding(.horizontal, -16)
            .padding(.top, -6)
        }

        if let setup = model.roles?.setup, setup.contains(where: { !$0.done }), !hideSetup {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    SectionLabel(tr("Getting started"))
                    Spacer()
                    Button(tr("Hide this")) { hideSetup = true }.font(Theme.display(15)).tracking(1).textCase(.uppercase).foregroundStyle(Theme.accentText)
                }
                CardStack { ForEach(setup) { SetupRow(step: $0).padding(.horizontal, 16).padding(.vertical, 12) } }
            }
        }

        if !t.liveNow.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                SectionLabel(tr("Live now"), count: t.liveNow.count)
                CardStack {
                    ForEach(t.liveNow) { s in
                        NavigationLink(value: VideoRoute(eventId: s.eventId)) {
                            HStack(spacing: 14) {
                                IconTile(symbol: "dot.radiowaves.left.and.right", tint: .red).symbolEffect(.pulse)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(s.title).font(.barlow(.body, .semibold)).foregroundStyle(Theme.rule)
                                    Text(tr("{0} is streaming · since {1}", s.startedBy ?? tr("Someone"), s.startedAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale))))
                                        .font(.barlow(.subheadline)).foregroundStyle(Theme.muted)
                                }
                                Spacer(minLength: 0)
                                Chevron()
                            }
                            .padding(14)
                        }
                        .buttonStyle(RowButtonStyle())
                    }
                }
            }
        }

        let events = t.events.filter { kid.isEmpty || $0.event.players.contains { $0.id == kid } }
        let next = events.first { !$0.event.isCancelled && $0.event.endsAt > .now }
        let later = events.filter { $0.id != next?.id && $0.event.endsAt > .now }
        let earlier = events.filter { $0.id != next?.id && $0.event.endsAt <= .now }

        if let scans = t.scanEvents, !scans.isEmpty { scanning(scans) }
        if let next { hero(next) }
        if !later.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                SectionLabel(tr("Later today"))
                ForEach(later) { row($0, past: false) }
            }
        }
        if !earlier.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                SectionLabel(tr("Earlier today"))
                ForEach(earlier) { row($0, past: true) }
            }
        }
        if events.isEmpty && (t.scanEvents ?? []).isEmpty {
            Text(tr("No events today. Rest and reset"))
                .font(.barlow(.callout)).foregroundStyle(Theme.muted)
                .frame(maxWidth: .infinity).padding(.vertical, 36)
                .card()
        }

        if !t.refGames.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                SectionLabel(tr("You're reffing"))
                CardStack {
                    ForEach(t.refGames) { g in
                        NavigationLink(value: RefRoute()) {
                            HStack(spacing: 14) {
                                IconTile(symbol: "flag.checkered")
                                VStack(alignment: .leading, spacing: 3) {
                                    SlantTag([Sport.of(g.sport).label, trv(g.role), g.status == "requested" ? tr("needs your answer") : nil].compactMap { $0 }.joined(separator: " · "))
                                    Text(g.title).font(.barlow(.body, .semibold)).foregroundStyle(Theme.rule)
                                    Text("\(g.startsAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale))) · \(g.locationName ?? "")").font(.barlow(.subheadline)).foregroundStyle(Theme.muted)
                                }
                                Spacer(minLength: 0)
                                Chevron()
                            }
                            .padding(14)
                        }
                        .buttonStyle(RowButtonStyle())
                    }
                }
            }
        }

        if t.openSubRequests > 0 {
            NavigationLink { DiscoverView() } label: {
                HStack(spacing: 14) {
                    IconTile(symbol: "hand.raised")
                    VStack(alignment: .leading, spacing: 2) {
                        Text(trn(t.openSubRequests, "1 team needs subs", "{0} teams need subs")).font(.barlow(.body, .semibold)).foregroundStyle(Theme.rule)
                        Text(tr("This week · tap to volunteer")).font(.barlow(.subheadline)).foregroundStyle(Theme.muted)
                    }
                    Spacer(minLength: 0)
                    Chevron()
                }
                .padding(14)
            }
            .buttonStyle(RowButtonStyle())
            .card()
        }
    }

    // MARK: Next up and the rest of the day

    /// "SOFIA · PRACTICE": whose it is and what it is, in that kid's colour.
    private func tag(_ te: TodayEvent) -> (text: String, color: Color) {
        let ps = te.event.players.filter { kid.isEmpty || $0.id == kid }
        let who = ps.map(\.firstName).joined(separator: " & ")
        let text = [who.isEmpty ? nil : who, te.event.type.label(for: te.event.sport)].compactMap { $0 }.joined(separator: " · ")
        return (text, Color(hex: ps.first?.color ?? te.event.teamColor))
    }

    private func rsvpable(_ te: TodayEvent) -> [EventPlayer] { te.event.players.filter { $0.canRsvp && (kid.isEmpty || $0.id == kid) } }

    private func answer(_ te: TodayEvent) -> RsvpStatus? {
        let ps = rsvpable(te)
        guard ps.count == 1 else { return nil }
        return rsvps["\(te.id):\(ps[0].id)"] ?? ps[0].rsvp
    }

    private func setRsvp(_ te: TodayEvent, _ status: RsvpStatus) {
        guard let p = rsvpable(te).first else { return }
        Task {
            do {
                try await model.api.send("PUT", "/events/\(te.id)/rsvps/\(p.id)", body: ["status": status.rawValue])
                rsvps["\(te.id):\(p.id)"] = status
                model.needs.removeAll { $0.eventId == te.id && $0.playerId == p.id && $0.kind == "rsvp" }
            } catch { self.error = error.userMessage }
        }
    }

    /// RSVP: a menu for one kid, the event page for several, the answer once given (tap to change).
    @ViewBuilder private func rsvpButton(_ te: TodayEvent, kind: BlockButtonStyle.Kind) -> some View {
        let ps = rsvpable(te)
        if ps.count > 1 {
            NavigationLink(value: EventRoute(id: te.id)) { Text(tr("RSVP")) }
                .buttonStyle(BlockButtonStyle(kind: kind, fill: kind != .outline))
        } else if !ps.isEmpty {
            let a = answer(te)
            Menu {
                Button(tr("Going"), systemImage: "checkmark") { setRsvp(te, .yes) }
                Button(tr("Maybe"), systemImage: "questionmark") { setRsvp(te, .maybe) }
                Button(tr("Can't go"), systemImage: "xmark") { setRsvp(te, .no) }
            } label: {
                if let a {
                    BlockLabel(kind: kind == .outline ? .outline : .secondary, fill: kind != .outline, color: a.color) {
                        HStack(spacing: 6) {
                            Image(systemName: a == .yes ? "checkmark" : a == .no ? "xmark" : "questionmark").font(.system(size: 13, weight: .bold))
                            Text(a.label)
                        }
                    }
                } else {
                    BlockLabel(kind: kind, fill: kind != .outline) { Text(tr("RSVP")) }
                }
            }
            .accessibilityLabel(a.map { tr("RSVP: {0}", $0.label) } ?? tr("RSVP"))
        }
    }

    /// Ticketed events today you can scan for: staff can be players too, so they show here.
    private func scanning(_ scans: [ScanEvent]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionLabel(tr("Scanning tickets"))
            CardStack {
                ForEach(scans) { s in
                    NavigationLink { ScanTicketsView(eventId: s.id, title: s.title).paper() } label: {
                        HStack(spacing: 14) {
                            IconTile(symbol: "qrcode.viewfinder")
                            VStack(alignment: .leading, spacing: 3) {
                                SlantTag(s.orgName)
                                Text(s.title).font(.barlow(.body, .semibold)).foregroundStyle(Theme.rule)
                                Text([s.startsAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)), s.venueName, tr("{0} of {1} in", s.checkedIn, s.sold),
                                      (s.parkingSold ?? 0) > 0 ? tr("{0} of {1} cars", s.parkingIn ?? 0, s.parkingSold ?? 0) : nil].compactMap { $0 }.joined(separator: " · "))
                                    .font(.barlow(.subheadline)).foregroundStyle(Theme.muted)
                            }
                            Spacer(minLength: 0)
                            Text(tr("Scan")).font(.barlow(.subheadline, .bold)).foregroundStyle(.white)
                                .padding(.horizontal, 12).padding(.vertical, 7)
                                .background(Theme.pitch, in: Capsule())
                        }
                        .padding(14)
                    }
                    .buttonStyle(RowButtonStyle())
                }
            }
        }
    }

    private func hero(_ te: TodayEvent) -> some View {
        let e = te.event
        let tg = tag(te)
        let happening = (e.startsAt...e.endsAt).contains(.now)
        let canLeave = e.startsAt > .now && (e.address != nil || e.locationName != nil)
        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                SlantTag(happening ? tr("On now") : tr("Next up"), solid: true)
                SlantTag(tg.text, color: tg.color)
                if te.asSub { SlantTag(tr("Subbing"), plain: true) }
            }
            .padding(.leading, 4)
            NavigationLink(value: EventRoute(id: te.id)) {
                HStack(spacing: 14) {
                    TimeTile(date: e.startsAt)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(e.displayTitle).font(.barlow(.headline, .semibold)).foregroundStyle(Theme.rule).multilineTextAlignment(.leading)
                        Text(e.locationName ?? tr("Location TBD")).font(.barlow(.subheadline)).foregroundStyle(Theme.muted)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if !rsvpable(te).isEmpty || canLeave {
                HStack(spacing: 10) {
                    rsvpButton(te, kind: .primary)
                    if canLeave {
                        Button { driveTimes([te]) } label: {
                            HStack(spacing: 8) {
                                Image(systemName: "location.north").rotationEffect(.degrees(45)).foregroundStyle(Theme.accentText)
                                Text(locating ? tr("Checking the drive…") : tr("When to leave"))
                            }
                        }
                        .buttonStyle(BlockButtonStyle(kind: .secondary))
                        .disabled(locating)
                    }
                }
            }
            extras(te)
        }
        .padding(16)
        .background { ZStack { Theme.card; KitStripes() } }
        .clipShape(.rect(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.line))
    }

    private func row(_ te: TodayEvent, past: Bool) -> some View {
        let e = te.event
        let tg = tag(te)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 14) {
                NavigationLink(value: EventRoute(id: te.id)) {
                    HStack(spacing: 14) {
                        TimeTile(date: e.startsAt, width: 72, height: 78, size: 29)
                        VStack(alignment: .leading, spacing: 4) {
                            SlantTag(tg.text, color: tg.color).padding(.leading, 3)
                            Text(e.displayTitle).font(.barlow(.headline, .semibold)).foregroundStyle(e.isCancelled ? Theme.muted : Theme.rule)
                                .strikethrough(e.isCancelled).multilineTextAlignment(.leading)
                            Text(e.isCancelled ? tr("Cancelled") : (e.locationName ?? tr("Location TBD"))).font(.barlow(.subheadline)).foregroundStyle(Theme.muted)
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                if !past && !e.isCancelled { rsvpButton(te, kind: .outline).fixedSize() }
            }
            extras(te)
        }
        .padding(12)
        .card()
        .opacity(past ? 0.7 : 1)
    }

    /// Score, drive time and video, under an event when there are any.
    @ViewBuilder private func extras(_ te: TodayEvent) -> some View {
        if let s = te.score {
            Text("\(s.isLive ? tr("● Live") : tr("Final")) · \(s.us)–\(s.them)\(s.isLive ? s.period.map { " · \(tr($0))" } ?? "" : "")".uppercased())
                .font(Theme.display(16)).tracking(1.2).foregroundStyle(s.isLive ? .red : Theme.rule)
        }
        if let d = drives[te.id] ?? nil {
            Label(d.summary, systemImage: "car")
                .font(.barlow(.subheadline, .semibold)).foregroundStyle(d.minutes <= longDriveMinutes && d.leaveAt.timeIntervalSinceNow < 900 ? Theme.maybe : Theme.accentText)
        }
        if te.liveStreams > 0 || te.canGoLive || te.recordings > 0 {
            HStack(spacing: 14) {
                if te.liveStreams > 0 { Label(tr("Live ({0})", te.liveStreams), systemImage: "dot.radiowaves.left.and.right").foregroundStyle(.red) }
                if te.canGoLive { Label(tr("You can go live"), systemImage: "video").foregroundStyle(Theme.accentText) }
                if te.recordings > 0 { Label(tr("Video ({0})", te.recordings), systemImage: "film").foregroundStyle(Theme.accentText) }
            }
            .font(.barlow(.caption, .bold))
        }
    }

    private func load() async {
        let start = Calendar.current.startOfDay(for: .now)
        let end = Calendar.current.date(byAdding: .day, value: 1, to: start)!
        let f = ISO8601.withFraction
        do {
            today = try await model.api.get("/today?from=\(f.string(from: start))&to=\(f.string(from: end))")
            if let t = today { await LeaveAlerts.reconcile(t.events.map(\.event)) }
            rsvps = [:]
            model.needs = today?.needs ?? []
            error = nil
        } catch is CancellationError {
        } catch { self.error = error.userMessage }
    }

    /// Drive times from here (or the saved home address), and a "leave in 5 minutes" alert for each.
    private func driveTimes(_ events: [TodayEvent]) {
        locating = true
        Task {
            let here = await location.current()
            let q = here.map { "?lat=\($0.coordinate.latitude)&lng=\($0.coordinate.longitude)" } ?? ""
            for te in events where te.event.startsAt > .now && !te.event.isCancelled {
                let d: DriveTime? = try? await model.api.get("/events/\(te.id)/drive\(q)")
                drives[te.id] = .some(d)
                if let d { await LeaveAlerts.schedule(d, title: te.event.displayTitle, startsAt: te.event.startsAt) }
            }
            locating = false
        }
    }
}

nonisolated struct VideoRoute: Hashable, Sendable { let eventId: String }
nonisolated struct RefRoute: Hashable, Sendable {}
nonisolated struct FormRoute: Hashable, Sendable { let formId: String; let playerId: String? }
nonisolated struct PaymentsRoute: Hashable, Sendable {}

/// A kid filter chip: condensed caps on a rounded block, inverted when chosen.
struct KidChip: View {
    let name: String
    let color: String?
    let on: Bool
    let tap: () -> Void
    var body: some View {
        Button(action: tap) {
            HStack(spacing: 8) {
                if let color { Swatch(color: Color(hex: color)) }
                Text(name.uppercased()).font(Theme.display(17)).tracking(1)
            }
            .padding(.horizontal, 14).padding(.vertical, 9)
            .foregroundStyle(on ? Theme.onInverse : Theme.rule)
            .background(on ? Theme.inverse : Theme.card, in: .rect(cornerRadius: 10))
            .overlay { if !on { RoundedRectangle(cornerRadius: 10).strokeBorder(Theme.line) } }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// RSVPs, payments, forms and requests waiting on you, answered right here. Opened from the "!" on
/// Today and from Needs you on Me.
struct NeedsSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    /// Only this kid's (and the household's) items; empty for everyone.
    var kid = ""
    /// Answered from here: shown as answered until the sheet closes.
    @State private var answered: [String: RsvpStatus] = [:]
    @State private var shown: [NeedsAnswer] = []
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                ErrorBanner(message: error).listRowBackground(Color.clear)
                ForEach(shown) { n in row(n).listRowBackground(Theme.card) }
                if shown.isEmpty {
                    ContentUnavailableView(tr("You're all caught up"), systemImage: "checkmark.circle").listRowBackground(Color.clear)
                }
            }
            .paper()
            .navigationTitle(tr("Needs you"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(tr("Done")) { dismiss() } } }
            .navigationDestination(for: EventRoute.self) { EventDetailView(eventId: $0.id).paper() }
            .navigationDestination(for: RefRoute.self) { _ in RefsView() }
            .navigationDestination(for: FormRoute.self) { FormFillView(formId: $0.formId, playerId: $0.playerId).paper() }
            .navigationDestination(for: PaymentsRoute.self) { _ in PaymentsView().paper() }
            .refreshable { await model.refreshNeeds(); fill() }
            .task { fill(); await model.refreshNeeds(); fill() }
        }
    }

    /// Keeps answered RSVPs in the list (marked) while the sheet is open.
    private func fill() {
        let current = model.needs.filter { kid.isEmpty || $0.playerId == nil || $0.playerId == kid }
        shown = current + shown.filter { s in answered[s.id] != nil && !current.contains { $0.id == s.id } }
    }

    @ViewBuilder private func row(_ n: NeedsAnswer) -> some View {
        let sub = n.kind == "rsvp"
            ? "\(n.title) · \(n.startsAt?.formatted(.dateTime.locale(L10n.locale).weekday().month().day().hour().minute()) ?? "")"
            : n.detail + (n.startsAt.map { " · " + (n.kind == "payment" ? tr("due {0}", $0.formatted(.dateTime.locale(L10n.locale).month().day())) : $0.formatted(.dateTime.locale(L10n.locale).month().day())) } ?? "")
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Image(systemName: needSymbol(n.kind)).frame(width: 28, height: 28)
                    .background(n.color.map { Color(hex: $0) } ?? Color.secondary.opacity(0.15), in: .circle)
                    .foregroundStyle(n.color == nil ? Color.primary : .white)
                VStack(alignment: .leading, spacing: 2) {
                    Text(n.kind == "rsvp" ? n.detail : n.title).font(.barlow(.body, .semibold))
                    Text(sub).font(.barlow(.caption)).foregroundStyle(.secondary)
                }
            }
            switch n.kind {
            case "rsvp":
                if let a = answered[n.id] {
                    Text(a.label).font(.barlow(.caption, .bold)).foregroundStyle(a.color)
                } else {
                    HStack {
                        Button(tr("Going")) { rsvp(n, .yes) }.buttonStyle(.borderedProminent).tint(Theme.going)
                        Button(tr("Can't")) { rsvp(n, .no) }.buttonStyle(.bordered)
                        Button(tr("Maybe")) { rsvp(n, .maybe) }.buttonStyle(.bordered)
                    }
                    .font(.barlow(.subheadline, .bold))
                }
            case "payment":
                Button(tr("Pay {0}", money(n.amountCents ?? 0))) { pay(n) }.buttonStyle(.borderedProminent).font(.barlow(.subheadline, .bold))
            case "form":
                let parts = n.id.split(separator: ":").map(String.init)
                NavigationLink(tr("Fill in and sign"), value: FormRoute(formId: parts[0], playerId: parts.count > 1 ? parts[1] : nil)).font(.barlow(.subheadline, .bold))
            case "ref_request":
                NavigationLink(tr("Answer"), value: RefRoute()).font(.barlow(.subheadline, .bold))
            case "sub_offer":
                if let e = n.eventId { NavigationLink(tr("Review offers"), value: EventRoute(id: e)).font(.barlow(.subheadline, .bold)) }
            case "family_link":
                NavigationLink(tr("Link to my family")) { FamilyLinkView(code: String(n.id.dropFirst("link:".count))).paper() }.font(.barlow(.subheadline, .bold))
            case "families":
                NavigationLink(tr("Invite families")) { FamiliesView(teamId: String(n.id.dropFirst("families:".count))).paper() }.font(.barlow(.subheadline, .bold))
            case "report":
                NavigationLink(tr("Review")) { ReportsView().paper() }.font(.barlow(.subheadline, .bold))
            default:
                // Join requests, registrations, free agents and the rest open their own page.
                if let link = AppLink(path: n.href), !link.isTab {
                    NavigationLink(tr("Open")) { link.destination }.font(.barlow(.subheadline, .bold))
                } else {
                    Button(tr("Open in Me")) { model.selectedTab = .me }.font(.barlow(.subheadline, .bold))
                }
            }
        }
        .padding(.vertical, 4)
    }

    private func needSymbol(_ kind: String) -> String {
        switch kind {
        case "rsvp": "calendar"
        case "payment": "dollarsign"
        case "form": "doc.text"
        case "sub_offer": "hand.raised"
        case "join_request": "person.badge.plus"
        case "ref_request": "flag.checkered"
        case "report": "shield"
        case "family_link", "families": "link"
        default: "trophy"
        }
    }

    private func rsvp(_ n: NeedsAnswer, _ s: RsvpStatus) {
        guard let e = n.eventId, let p = n.playerId else { return }
        Task {
            do {
                try await model.api.send("PUT", "/events/\(e)/rsvps/\(p)", body: ["status": s.rawValue])
                answered[n.id] = s
                model.needs.removeAll { $0.id == n.id }
            } catch { self.error = error.userMessage }
        }
    }

    private func pay(_ n: NeedsAnswer) {
        Task {
            do {
                let c: CheckoutURL = try await model.api.send("POST", "/payments/\(n.id)/checkout")
                if let url = model.absolute(c.url) { openURL(url) }
                try? await Task.sleep(for: .seconds(1))
                await model.refreshNeeds()
            } catch { self.error = error.userMessage }
        }
    }

}
