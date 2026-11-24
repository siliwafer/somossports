import SwiftUI

/// Today: what's on for you and your family, who's live, what needs you
/// (RSVPs, payments, forms, requests), games you ref, and when to leave.
/// In organizer mode it shows the organization's day instead.
struct TodayView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        NavigationStack {
            Group {
                if !model.orgMode.isEmpty { OrgTodayView(orgId: model.orgMode) } else { PersonalToday() }
            }
            .paper()
            .toolbar { ToolbarItem(placement: .topBarTrailing) { OrgModeMenu() } }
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

    /// RSVPs, payments, forms and requests waiting on you, for the kid picked above.
    private var needs: [NeedsAnswer] { model.needs.filter { kid.isEmpty || $0.playerId == nil || $0.playerId == kid } }

    var body: some View {
        List {
            if let t = today {
                if t.kids.count > 1 {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            KidChip(name: tr("Everyone"), color: nil, on: kid.isEmpty) { kid = "" }
                            ForEach(t.kids) { k in KidChip(name: k.firstName, color: k.color, on: kid == k.id) { kid = kid == k.id ? "" : k.id } }
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
                }

                if let setup = model.roles?.setup, setup.contains(where: { !$0.done }), !hideSetup {
                    Section {
                        ForEach(setup) { SetupRow(step: $0) }
                        Button(tr("Hide this")) { hideSetup = true }.font(.barlow(.caption, .bold))
                    } header: { SectionHeading(tr("Getting started")) }
                    .listRowBackground(Theme.card)
                }

                if !t.liveNow.isEmpty {
                    Section {
                        ForEach(t.liveNow) { s in
                            NavigationLink(value: VideoRoute(eventId: s.eventId)) {
                                HStack(spacing: 12) {
                                    Image(systemName: "dot.radiowaves.left.and.right").foregroundStyle(.red).symbolEffect(.pulse)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(s.title).font(.barlow(.body, .semibold))
                                        Text(tr("{0} is streaming · since {1}", s.startedBy ?? tr("Someone"), s.startedAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale))))
                                            .font(.barlow(.caption)).foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .listRowBackground(Theme.card)
                        }
                    } header: { SectionHeading(tr("Live now"), count: t.liveNow.count) }
                }

                let events = t.events.filter { kid.isEmpty || $0.event.players.contains { $0.id == kid } }
                Section {
                    ForEach(events) { te in
                        NavigationLink(value: EventRoute(id: te.id)) { TodayRow(item: te, drive: drives[te.id] ?? nil) }
                            .listRowBackground(Theme.card)
                    }
                    if events.isEmpty {
                        Text(tr("Nothing on today. Enjoy the day off.")).font(.barlow(.callout)).foregroundStyle(.secondary).listRowBackground(Theme.card)
                    } else if events.contains(where: { $0.event.startsAt > .now && !$0.event.isCancelled }) {
                        Button(locating ? tr("Checking the drive…") : tr("When to leave"), systemImage: "car") { driveTimes(events) }
                            .font(.barlow(.subheadline, .bold)).disabled(locating).listRowBackground(Theme.card)
                    }
                } header: { SectionHeading(tr("On today"), count: events.count) }

                if !t.refGames.isEmpty {
                    Section {
                        ForEach(t.refGames) { g in
                            NavigationLink(value: RefRoute()) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Kicker([Sport.of(g.sport).label, trv(g.role), g.status == "requested" ? tr("needs your answer") : nil].compactMap { $0 }.joined(separator: " · "), color: Theme.cone, size: 12)
                                    Text(g.title).font(.barlow(.body, .semibold))
                                    Text("\(g.startsAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale))) · \(g.locationName ?? "")").font(.barlow(.caption)).foregroundStyle(.secondary)
                                }
                            }
                            .listRowBackground(Theme.card)
                        }
                    } header: { SectionHeading(tr("You're reffing")) }
                }

                if t.openSubRequests > 0 {
                    NavigationLink { DiscoverView() } label: {
                        Label(trn(t.openSubRequests, "1 team is looking for subs this week", "{0} teams are looking for subs this week"), systemImage: "hand.raised")
                            .font(.barlow(.body, .medium))
                    }
                    .listRowBackground(Theme.card)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
            ErrorBanner(message: error).listRowBackground(Color.clear)
        }
        .listSectionSpacing(18)
        .navigationTitle(Date.now.formatted(.dateTime.locale(L10n.locale).weekday(.wide).month(.wide).day()))
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                if !needs.isEmpty { NeedsButton(count: needs.count) { showNeeds = true } }
            }
        }
        .sheet(isPresented: $showNeeds, onDismiss: { Task { await load() } }) { NeedsSheet(kid: kid) }
        .refreshable { await load() }
        .task { await load(); while !Task.isCancelled { try? await Task.sleep(for: .seconds(30)); await load() } }
    }

    private func load() async {
        let start = Calendar.current.startOfDay(for: .now)
        let end = Calendar.current.date(byAdding: .day, value: 1, to: start)!
        let f = ISO8601.withFraction
        do {
            today = try await model.api.get("/today?from=\(f.string(from: start))&to=\(f.string(from: end))")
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
                if let d { await LeaveAlerts.schedule(d, title: te.event.displayTitle) }
            }
            locating = false
        }
    }
}

nonisolated struct VideoRoute: Hashable, Sendable { let eventId: String }
nonisolated struct RefRoute: Hashable, Sendable {}
nonisolated struct FormRoute: Hashable, Sendable { let formId: String; let playerId: String? }
nonisolated struct PaymentsRoute: Hashable, Sendable {}

struct KidChip: View {
    let name: String
    let color: String?
    let on: Bool
    let tap: () -> Void
    var body: some View {
        Button(action: tap) {
            HStack(spacing: 6) {
                if let color { KidDot(hex: color, size: 9) }
                Text(name).font(.barlow(.subheadline, .semibold))
            }
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background(on ? Theme.pitch : Theme.card, in: .capsule)
            .foregroundStyle(on ? Theme.onFill : .primary)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

private struct TodayRow: View {
    let item: TodayEvent
    let drive: DriveTime?
    private var e: TeamEvent { item.event }
    private var happening: Bool { (e.startsAt...e.endsAt).contains(.now) }
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            RoundedRectangle(cornerRadius: 2).fill(e.accent).frame(width: 5).frame(maxHeight: .infinity)
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Kicker(e.type.label(for: e.sport), color: Theme.cone, size: 12)
                    if happening { Kicker(tr("Happening now"), color: Theme.going, size: 12) }
                    if item.asSub { Kicker(tr("Subbing"), color: Theme.maybe, size: 12) }
                    Spacer()
                    Text("\(e.startsAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.locale)))").font(.barlow(.subheadline, .bold))
                }
                Text(e.displayTitle).font(Theme.display(19, relativeTo: .headline)).strikethrough(e.isCancelled)
                Text(e.locationName ?? tr("Location TBD")).font(.barlow(.caption)).foregroundStyle(.secondary)
                if let s = item.score {
                    Text("\(s.isLive ? tr("● Live") : tr("Final")) · \(s.us)–\(s.them)\(s.isLive ? s.period.map { " · \(tr($0))" } ?? "" : "")")
                        .font(.barlow(.subheadline, .bold)).foregroundStyle(s.isLive ? .red : .primary)
                }
                if let d = drive {
                    Label(d.summary, systemImage: "car")
                        .font(.barlow(.caption, .bold)).foregroundStyle(d.minutes <= longDriveMinutes && d.leaveAt.timeIntervalSinceNow < 900 ? Theme.cone : Theme.pitch)
                }
                HStack(spacing: 10) {
                    if item.liveStreams > 0 { Label(tr("Live ({0})", item.liveStreams), systemImage: "dot.radiowaves.left.and.right").foregroundStyle(.red) }
                    if item.canGoLive { Label(tr("You can go live"), systemImage: "video").foregroundStyle(Theme.pitch) }
                    if item.recordings > 0 { Label(tr("Video ({0})", item.recordings), systemImage: "film").foregroundStyle(Theme.pitch) }
                }
                .font(.barlow(.caption, .bold))
            }
        }
        .padding(.vertical, 4)
        .fixedSize(horizontal: false, vertical: true)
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
                Button(tr("Review in Chat")) { model.selectedTab = .chat }.font(.barlow(.subheadline, .bold))
            default:
                Button(tr("Open in Me")) { model.selectedTab = .me }.font(.barlow(.subheadline, .bold))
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

/// "!" in the toolbar for what needs you, with a pulsing dot while anything is waiting.
private struct NeedsButton: View {
    let count: Int
    let action: () -> Void
    @State private var pulse = false

    var body: some View {
        Button(action: action) {
            Image(systemName: "exclamationmark")
                .font(.system(size: 17, weight: .heavy))
                .frame(width: 30, height: 30)
                .overlay(alignment: .topTrailing) {
                    if count > 0 {
                        Circle().fill(Theme.cone)
                            .frame(width: 10, height: 10)
                            .opacity(pulse ? 0.25 : 1)
                            .offset(x: 4, y: -2)
                            .animation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true), value: pulse)
                            .onAppear { pulse = true }
                    }
                }
        }
        .accessibilityLabel(tr("Needs you"))
        .accessibilityValue(count > 0 ? "\(count)" : "")
    }
}
