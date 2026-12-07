/**
 * API data shapes (JSON, camelCase). These mirror docs/API.md and are
 * re-declared as Codable structs on iOS and @Serializable classes on Android.
 */

export type Tier = 'child' | 'teen' | 'adult';
export type EventType = 'game' | 'practice' | 'tournament' | 'expo' | 'event';
export type RsvpStatus = 'yes' | 'no' | 'maybe';
export type FeedScope = 'household' | 'player' | 'team' | 'mine';
export type ChannelKind = 'team' | 'parents' | 'announcements' | 'direct' | 'org';

export interface User {
	id: string;
	email: string;
	name: string;
	householdId: string | null;
	playerId: string | null;
	emailVerified: boolean;
	tier: Tier;
	isGuardian: boolean;
	canMessage: boolean;
	/** Chosen language (en, es, zh), or null to follow the device. */
	locale: string | null;
	preferences: { notifyChanges: boolean; notifyChat: boolean; notifyReminders: boolean };
	/** The app icon they picked (see lib/appicons.ts); also the web favicon once signed in. */
	appIcon: string;
}

export interface Player {
	id: string;
	householdId: string;
	firstName: string;
	lastName: string;
	birthdate: string;
	age: number;
	tier: Tier;
	color: string;
	hasLogin: boolean;
	loginEmail: string | null;
	consentVerified: boolean;
	/** A consent email for an under-13 login was sent and not yet answered. */
	consentPending: boolean;
	teams: { id: string; name: string; sport: string; jersey: string | null }[];
}

export interface Guardian {
	id: string;
	name: string;
	email: string;
	phone: string | null;
}

export interface Household {
	id: string;
	name: string;
	guardians: Guardian[];
	players: Player[];
}

export interface TeamSummary {
	id: string;
	name: string;
	sport: string;
	season: string;
	ageGroup: string | null;
	color: string;
	clubId: string | null;
	clubName: string | null;
	access: 'staff' | 'club' | 'family' | 'player';
	canManage: boolean;
	myPlayerIds: string[];
	rosterCount: number;
	/** Open join requests from Discover; counted only for coaches and club directors. */
	pendingRequests: number;
}

export interface RosterEntry {
	playerId: string;
	firstName: string;
	lastName: string;
	jersey: string | null;
	position: string | null;
	age: number;
	guardians: { id: string; name: string }[];
}

export interface Listing {
	listed: boolean;
	recruiting: boolean;
	level: 'rec' | 'club' | 'school' | 'adult';
	gender: 'coed' | 'girls' | 'boys' | null;
	city: string | null;
	about: string | null;
}

export interface Team extends TeamSummary, Listing {
	timezone: string;
	roster: RosterEntry[];
	staff: { userId: string; name: string; role: 'coach' | 'manager' }[];
	familyInviteCode: string | null;
	staffInviteCode: string | null;
	/** Whether the staff code makes coaches or team managers. */
	staffInviteRole?: 'coach' | 'manager' | null;
	/** Whether families may post clips of this team's games publicly. */
	publicClips?: boolean;
	/** Families brought in by an import (coaches only): how many have linked their account. */
	families: { total: number; linked: number } | null;
}

export interface EventPlayer {
	id: string;
	firstName: string;
	color: string;
	rsvp: RsvpStatus | null;
	canRsvp: boolean;
}

export interface Conflict {
	eventId: string;
	displayTitle: string;
}

export interface TeamEvent {
	id: string;
	teamId: string;
	teamName: string;
	teamColor: string;
	sport: string;
	type: EventType;
	title: string | null;
	opponent: string | null;
	homeAway: 'home' | 'away' | 'neutral' | null;
	startsAt: string;
	endsAt: string;
	arriveAt: string | null;
	locationName: string | null;
	address: string | null;
	mapsUrl: string | null;
	notes: string | null;
	status: 'scheduled' | 'cancelled';
	cancelReason: string | null;
	displayTitle: string;
	players: EventPlayer[];
	conflicts: Conflict[];
	drivers: string[];
	canManage: boolean;
	/** League game: the match this is one side of. */
	matchId?: string | null;
	/** One of your players is subbing in on another team's event. */
	asSub?: boolean;
	/** The trip (hotel, rooms, flights) the team posted for this event. */
	tripId: string | null;
	/** A trip was posted, or it's over three hours' drive from home. */
	travel: boolean;
	/** Rough drive from home in minutes, when both addresses are known. */
	driveMinutes: number | null;
	updatedAt: string;
}

export interface RsvpRow {
	playerId: string;
	firstName: string;
	lastName: string;
	status: RsvpStatus | null;
	note: string | null;
	present: boolean | null;
}

export interface Ride {
	id: string;
	driverId: string;
	driverName: string;
	direction: 'to' | 'from' | 'both';
	seats: number;
	note: string | null;
	passengers: { playerId: string; firstName: string }[];
	seatsLeft: number;
	isMine: boolean;
}

export interface EventDetail extends TeamEvent {
	rsvps: RsvpRow[];
	counts: { yes: number; no: number; maybe: number; none: number };
	rides: Ride[];
	canDrive: boolean;
}

export interface Channel {
	id: string;
	teamId: string | null;
	teamName: string | null;
	kind: ChannelKind;
	name: string;
	canPost: boolean;
	unread: number;
	lastMessage: { body: string; senderName: string | null; createdAt: string } | null;
	members: { id: string; name: string; reason: 'member' | 'guardian_copy' }[] | null;
	/** Who else can read this, or why messages can't be deleted (players under 18 are in it). */
	notice: string | null;
	/** Players under 18 are in this conversation: messages can't be deleted. */
	minors: boolean;
}

export interface Message {
	id: string;
	seq: number;
	channelId: string;
	senderId: string | null;
	senderName: string | null;
	body: string;
	system: boolean;
	createdAt: string;
	/** Removed by the sender: the text is hidden from everyone. */
	deleted?: boolean;
	/** Photos and documents sent with the message. */
	attachments?: Attachment[];
}

/** A photo or document sent in chat. `url` is signed and works for a day. */
export interface Attachment {
	id: string;
	kind: 'photo' | 'file';
	name: string;
	type: string;
	size: number;
	url: string;
}

/** Something shared in a conversation, for its info screen. */
export interface SharedItem {
	messageId: string;
	senderName: string | null;
	createdAt: string;
}

/** A conversation's info screen: what's been shared, then who's in it. */
export interface ChannelInfo {
	photos: (Attachment & SharedItem)[];
	files: (Attachment & SharedItem)[];
	/** Links people posted. `path` is set for links to pages in this app (open them in the app). */
	links: (SharedItem & { url: string; title: string; path: string | null })[];
	members: { id: string; name: string; role: string; you: boolean }[];
}

export interface MessageReport {
	id: string;
	messageId: string;
	channelId: string;
	channelName: string;
	body: string;
	senderName: string | null;
	reporterName: string;
	reason: string;
	createdAt: string;
}

export interface CalendarFeed {
	id: string;
	name: string;
	scope: FeedScope;
	scopeId: string | null;
	alarmMinutes: number;
	httpsUrl: string;
	webcalUrl: string;
	googleUrl: string;
	outlookUrl: string;
	lastFetchedAt: string | null;
}

export interface Notification {
	id: string;
	kind: string;
	title: string;
	body: string;
	eventId: string | null;
	/** The page this opens, e.g. /forms/frm_1?player=ply_2. */
	path: string | null;
	read: boolean;
	createdAt: string;
}

export interface Contact {
	id: string;
	name: string;
	relation: string;
	tier: Tier;
}

/** A team as Discover shows it: its own details, never its players. */
export interface DiscoverTeam {
	id: string;
	name: string;
	sport: string;
	season: string;
	ageGroup: string | null;
	gender: Listing['gender'];
	level: Listing['level'];
	city: string | null;
	about: string | null;
	color: string;
	clubName: string | null;
	recruiting: boolean;
	rosterCount: number;
	coaches: string[];
	/** Your players already on it. */
	myPlayerIds: string[];
	/** Your players' latest requests to join. */
	requests: { playerId: string; status: JoinRequest['status'] }[];
}

export interface JoinRequest {
	id: string;
	teamId: string;
	playerId: string;
	playerName: string;
	age: number;
	requestedBy: string | null;
	message: string | null;
	status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
	createdAt: string;
}

// ---------- Organizations, leagues and brackets ----------

export type OrgRole = 'admin' | 'scheduler' | 'ref_coordinator' | 'ticketing' | 'scanner';
export type DivisionGender = 'coed' | 'girls' | 'boys' | 'women' | 'men' | 'open';
export type DivisionFormat = 'single_elim' | 'round_robin';

export interface OrgSummary {
	id: string;
	name: string;
	kind: 'rec_center' | 'league' | 'school' | 'club';
	city: string | null;
	about: string | null;
	/** Your roles here; empty when you only follow it through a team. */
	roles: OrgRole[];
	leagueCount: number;
}

export interface DivisionTeam {
	teamId: string;
	name: string;
	color: string;
	status: 'pending' | 'accepted' | 'declined';
	seed: number | null;
	wins: number;
	losses: number;
	ties: number;
	/** You coach this team (so you can withdraw it). */
	mine: boolean;
	/** Players outside the division's birthdate window. */
	ineligible: number;
	/** The league fee for this team, when there is one. */
	fee: 'due' | 'paid' | 'waived' | null;
}

export interface MatchSide {
	teamId: string | null;
	name: string | null;
	color: string | null;
	score: number | null;
}

export interface Match {
	id: string;
	divisionId: string;
	round: number;
	slot: number;
	/** "Final", "Semifinal", "Round 1"… */
	roundName: string;
	home: MatchSide;
	away: MatchSide;
	startsAt: string | null;
	endsAt: string | null;
	locationName: string | null;
	address: string | null;
	status: 'scheduled' | 'final' | 'cancelled';
	winnerTeamId: string | null;
	/** id: the assignment, for taking a ref off the game. */
	refs: { id: string; userId: string; name: string; role: string; status: string }[];
}

export interface Division {
	id: string;
	leagueId: string;
	name: string;
	ageGroup: string | null;
	gender: DivisionGender;
	format: DivisionFormat;
	maxTeams: number | null;
	teams: DivisionTeam[];
	matches: Match[];
	/** Bracket or schedule has been made. */
	scheduled: boolean;
	feeCents: number | null;
	bornAfter: string | null;
	bornBefore: string | null;
	standings: Standing[];
	freeAgents: number;
}

export interface League {
	id: string;
	orgId: string;
	orgName: string;
	name: string;
	sport: string;
	season: string;
	registrationOpen: boolean;
	divisions: Division[];
	canManage: boolean;
	/** League-wide forms (waivers), with how many players have signed: for organization admins. */
	forms?: { id: string; kind: string; title: string; done: number; total: number }[];
}

export interface OrgDetail extends OrgSummary {
	leagues: League[];
	canManage: boolean;
	isAdmin: boolean;
	slug: string | null;
	public: boolean;
	staff: { userId: string; name: string; role: OrgRole }[];
	/** Admins and ticketing staff run venues and ticket sales. */
	canTicket: boolean;
	/** Admins, ticketing staff and scanners check tickets in. */
	canScan: boolean;
	/** The organization's venues, for its staff (empty for everyone else). */
	venues: VenueSummary[];
	playerFee: OrgPlayerFee;
}

// ---------- Venues and seating charts ----------

/** A point on a seating chart: fractions (0..1) of the image's width and height. */
export type ChartPoint = [number, number];

export interface VenueSummary {
	id: string;
	orgId: string;
	name: string;
	address: string | null;
	/** Reserved seats plus general-admission capacity. */
	capacity: number;
	sectionCount: number;
	hasChart: boolean;
}

export interface VenueSeat {
	id: string;
	row: string;
	seat: string;
	x: number;
	y: number;
	accessible: boolean;
}

export interface VenueSection {
	id: string;
	name: string;
	kind: 'reserved' | 'ga';
	color: string;
	points: ChartPoint[];
	/** General admission: how many people fit. Reserved: the seat count. */
	capacity: number;
	seats: VenueSeat[];
}

export interface VenueDetail extends VenueSummary {
	orgName: string;
	/** The top-down chart image; null until one is uploaded. */
	imageUrl: string | null;
	imageWidth: number | null;
	imageHeight: number | null;
	sections: VenueSection[];
	canManage: boolean;
}

// ---------- Referees ----------

export interface RefProfile {
	userId: string;
	name: string;
	sports: string[];
	city: string | null;
	bio: string | null;
	available: boolean;
}

export interface RefGame {
	assignmentId: string;
	role: 'referee' | 'assistant' | 'scorekeeper';
	status: 'requested' | 'accepted' | 'declined' | 'assigned' | 'cancelled';
	assignedBy: string | null;
	orgName: string | null;
	note: string | null;
	sport: string;
	title: string;
	startsAt: string;
	endsAt: string;
	locationName: string | null;
	address: string | null;
	mapsUrl: string | null;
	teams: { id: string; name: string; color: string; coaches: string[]; roster: { firstName: string; lastName: string; jersey: string | null }[] }[];
	otherRefs: { name: string; role: string }[];
}

// ---------- Subs ----------

export interface SubOffer {
	id: string;
	playerId: string;
	playerName: string;
	age: number;
	offeredBy: string | null;
	message: string | null;
	status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
	createdAt: string;
}

export interface SubRequest {
	id: string;
	eventId: string;
	teamId: string;
	teamName: string;
	teamColor: string;
	sport: string;
	ageGroup: string | null;
	gender: string | null;
	city: string | null;
	title: string;
	startsAt: string;
	endsAt: string;
	locationName: string | null;
	spots: number;
	filled: number;
	position: string | null;
	note: string | null;
	status: 'open' | 'filled' | 'cancelled';
	/** Offers: every one for people on the team, only your own players' for everyone else. */
	offers: SubOffer[];
	/** You're on this team, so you can accept or decline offers. */
	canDecide: boolean;
}

// ---------- Game video ----------

export type MarkerKind = 'score' | 'penalty' | 'save' | 'foul' | 'substitution' | 'highlight' | 'note' | 'moment';

export interface StreamMarker {
	id: string;
	atSeconds: number;
	kind: MarkerKind;
	label: string | null;
	playerId: string | null;
	playerName: string | null;
	visibility: 'team' | 'family';
	createdBy: string | null;
	mine: boolean;
}

export interface Clip {
	id: string;
	streamId: string;
	eventId: string;
	startSeconds: number;
	endSeconds: number;
	title: string | null;
	status: 'pending' | 'ready' | 'failed';
	/** Play this (HLS or MP4) once ready. */
	playbackUrl: string | null;
	/** Save to the device. */
	downloadUrl: string | null;
	createdBy: string | null;
	createdAt: string;
}

export interface Stream {
	id: string;
	eventId: string;
	title: string | null;
	startedBy: string | null;
	status: 'live' | 'processing' | 'ready' | 'failed';
	startedAt: string;
	endedAt: string | null;
	durationSeconds: number | null;
	/** Live HLS while live, the recording once ready. */
	playbackUrl: string | null;
	/** Only for the person streaming. */
	ingest: { rtmpUrl: string | null; streamKey: string | null; whipUrl: string | null } | null;
	mine: boolean;
	markers: StreamMarker[];
	clips: Clip[];
}

export interface GameVideo {
	eventId: string;
	title: string;
	teamId: string;
	sport: string;
	startsAt: string;
	endsAt: string;
	/** Now is within an hour of the event, so parents can go live. */
	canGoLive: boolean;
	/** Why going live isn't possible, if it isn't. */
	goLiveReason: string | null;
	canTag: boolean;
	/** Streaming is configured on this server. */
	streamingAvailable: boolean;
	/** cloud: publish to Cloudflare (WHIP from browsers, RTMPS from apps). local: development ffmpeg (RTMP from apps, test pattern anywhere). */
	provider: 'cloud' | 'local' | null;
	streams: Stream[];
	players: { id: string; firstName: string; mine: boolean }[];
}

export interface ProfilePost {
	id: string;
	userId: string;
	userName: string;
	caption: string | null;
	visibility: 'family' | 'public';
	clip: Clip;
	eventTitle: string;
	createdAt: string;
	mine: boolean;
	/** The poster, or a coach of the team whose video it's from. */
	canRemove?: boolean;
}

export interface Profile {
	userId: string;
	name: string;
	householdName: string | null;
	isRef: boolean;
	posts: ProfilePost[];
}

// ---------- Today ----------

export interface TodayEvent extends TeamEvent {
	liveStreams: number;
	recordings: number;
	canGoLive: boolean;
	/** You are a sub (guest) on this event. */
	asSub: boolean;
	score: LiveScore | null;
}

export interface Today {
	date: string;
	events: TodayEvent[];
	refGames: RefGame[];
	/** Ticketed events today that you can scan tickets for. */
	scanEvents: ScanEvent[];
	liveNow: { streamId: string; eventId: string; title: string; teamName: string; teamColor: string; startedBy: string | null; startedAt: string }[];
	openSubRequests: number;
	pending: { joinRequests: number; subOffers: number; refRequests: number; divisionRequests: number };
	/** Everything waiting on you, newest-due first: RSVPs, payments, forms, requests. */
	needs: NeedsAnswer[];
	/** Your kids (and you, if you play), for the per-kid filter. */
	kids: { id: string; firstName: string; color: string }[];
}

// ---------- Roles and onboarding ----------

export type Role = 'parent' | 'player' | 'coach' | 'ref' | 'organizer';

export interface MyRoles {
	/** What the person picked when they joined. */
	picked: Role[];
	/** Picked, plus what they actually do (coaching a team makes you a coach, and so on). */
	roles: Role[];
	onboarded: boolean;
	/** Organizations you can switch into organizer mode for. */
	orgs: { id: string; name: string }[];
	/** Your own player record, when you play yourself. */
	selfPlayerId: string | null;
	homeAddress: string | null;
	setup: SetupStep[];
}

export interface SetupStep {
	id: string;
	role: Role;
	title: string;
	detail: string;
	href: string;
	done: boolean;
}

/** Something on Today waiting for this person. */
export interface NeedsAnswer {
	kind: 'rsvp' | 'payment' | 'form' | 'sub_offer' | 'join_request' | 'ref_request' | 'registration' | 'free_agent' | 'report' | 'family_link' | 'families';
	id: string;
	title: string;
	detail: string;
	/** Which kid it's about (for the per-kid filter). */
	playerId: string | null;
	playerName: string | null;
	color: string | null;
	eventId: string | null;
	startsAt: string | null;
	amountCents: number | null;
	href: string;
}

export interface SubAvailability {
	available: boolean;
	playerId: string | null;
	sports: string[];
	positions: string | null;
	city: string | null;
	maxMiles: number | null;
}

export interface AvailableSub {
	userId: string;
	name: string;
	playerId: string;
	age: number;
	sports: string[];
	positions: string | null;
	city: string | null;
}

export interface FreeAgent {
	id: string;
	divisionId: string;
	divisionName: string;
	leagueName: string;
	orgName: string;
	playerId: string;
	playerName: string;
	age: number;
	positions: string | null;
	note: string | null;
	status: 'waiting' | 'placed' | 'withdrawn';
	teamId: string | null;
	teamName: string | null;
	mine: boolean;
	createdAt: string;
}

// ---------- Organizer mode ----------

export interface OrgGame {
	matchId: string;
	divisionId: string;
	divisionName: string;
	leagueName: string;
	sport: string;
	round: number;
	startsAt: string | null;
	endsAt: string | null;
	locationName: string | null;
	address: string | null;
	home: { teamId: string; name: string; color: string } | null;
	away: { teamId: string; name: string; color: string } | null;
	homeScore: number | null;
	awayScore: number | null;
	status: 'scheduled' | 'final' | 'cancelled';
	refs: { id: string; name: string; status: string }[];
	live: { home: number; away: number; period: string | null } | null;
}

export interface OrgToday {
	org: { id: string; name: string; slug: string | null; public: boolean };
	date: string;
	games: OrgGame[];
	scoresToEnter: OrgGame[];
	needRefs: OrgGame[];
	registrations: { divisionId: string; divisionName: string; leagueName: string; teamId: string; teamName: string; createdAt: string }[];
	freeAgents: FreeAgent[];
	unpaid: { count: number; cents: number };
	channelId: string | null;
}

export interface OrgSchedule {
	from: string;
	to: string;
	locations: string[];
	games: OrgGame[];
}

// ---------- Payments ----------

export type ChargeKind = 'registration' | 'dues' | 'expense';

export interface PaymentLine {
	id: string;
	chargeId: string;
	kind: ChargeKind;
	title: string;
	/** Who owes it: a family, or a team for a league fee. */
	payer: string;
	householdId: string | null;
	teamId: string | null;
	playerName: string | null;
	amountCents: number;
	status: 'due' | 'paid' | 'waived' | 'refunded';
	method: string | null;
	paidAt: string | null;
	dueAt: string | null;
	from: string;
	canPay: boolean;
}

export interface Charge {
	id: string;
	kind: ChargeKind;
	title: string;
	note: string | null;
	amountCents: number;
	dueAt: string | null;
	teamId: string | null;
	teamName: string | null;
	orgId: string | null;
	divisionId: string | null;
	createdAt: string;
	totals: { dueCents: number; paidCents: number; lines: number; paidLines: number };
	lines: PaymentLine[];
	canManage: boolean;
}

/** An organization's per-player registration: one payment covers any of its teams until `until`. */
export interface OrgPlayerFee {
	feeCents: number | null;
	until: string | null;
	/** This period's charge, with every player's line (admins only). */
	charge: Charge | null;
}

export type PayeeKind = 'org' | 'club' | 'team';

/**
 * Where an organization, club or team gets paid out (a Stripe Express account).
 *  none: not connected. onboarding: started, details not finished. pending: Stripe is
 *  verifying. action: Stripe needs more from them. ready: card payments are sent to it.
 */
export type PayoutStatus = 'none' | 'onboarding' | 'pending' | 'action' | 'ready';

export interface PayoutTransfer {
	id: string;
	title: string;
	amountCents: number;
	status: 'held' | 'sent' | 'failed' | 'reversed';
	/** Tickets wait until the event starts. */
	holdUntil: string | null;
	createdAt: string;
	sentAt: string | null;
	/** Who it went (or will go) to, when that's someone else: a team's club. */
	recipient: string | null;
}

export interface PayoutAccount {
	payeeKind: PayeeKind;
	payeeId: string;
	name: string;
	provider: MyPayments['provider'];
	status: PayoutStatus;
	payoutsEnabled: boolean;
	/** Can connect the account and open the Stripe dashboard (org admins, club owners and treasurers, head coaches). */
	canManage: boolean;
	/** A team without its own account is paid through its club's, when the club has one. */
	viaClub: { id: string; name: string; status: PayoutStatus } | null;
	heldCents: number;
	sentCents: number;
	failedCents: number;
	recent: PayoutTransfer[];
}

export interface MyPayments {
	/** 'stripe' takes cards; 'test' marks payments paid without charging (development only); null means not set up. */
	provider: 'stripe' | 'test' | null;
	due: PaymentLine[];
	paid: PaymentLine[];
}

// ---------- Live score and stats ----------

export interface StatKind {
	id: string;
	label: string;
	/** Points this adds to the score (0 for things like assists). */
	points: number;
}

export interface LiveScore {
	eventId: string;
	us: number;
	them: number;
	period: string | null;
	status: 'live' | 'final';
	teamName: string;
	opponent: string | null;
	updatedAt: string;
}

export interface StatEntry {
	id: string;
	playerId: string | null;
	playerName: string | null;
	side: 'us' | 'them';
	stat: string;
	points: number;
	period: string | null;
	createdAt: string;
}

export interface GameSheet {
	eventId: string;
	sport: string;
	score: LiveScore | null;
	canKeep: boolean;
	scorekeeper: { id: string; name: string } | null;
	kinds: StatKind[];
	periods: string[];
	players: { id: string; firstName: string; lastName: string; jersey: string | null }[];
	stats: StatEntry[];
	recap: string | null;
	/** Adults on the team the staff can hand the scorebook to. */
	helpers: { id: string; name: string }[];
}

export interface TeamStats {
	teamId: string;
	record: { w: number; l: number; t: number };
	kinds: StatKind[];
	players: { playerId: string; name: string; jersey: string | null; games: number; points: number; totals: Record<string, number> }[];
}

export interface Standing {
	teamId: string;
	teamName: string;
	played: number;
	w: number;
	l: number;
	t: number;
	pf: number;
	pa: number;
	diff: number;
	pts: number;
}

// ---------- Forms ----------

export interface FormField {
	id: string;
	label: string;
	/** checkbox: "I agree…" ticked (answer "yes"). */
	type: 'text' | 'longtext' | 'yesno' | 'date' | 'checkbox';
	required: boolean;
}

/** One of your players' signed copies of a form. */
export interface FormSigned {
	responseId: string;
	playerId: string;
	playerName: string;
	signedAt: string;
	/** False for signatures from before sealed records. */
	sealed: boolean;
}

export interface Form {
	id: string;
	kind: 'waiver' | 'medical' | 'custom';
	title: string;
	body: string | null;
	fields: FormField[];
	teamId: string | null;
	leagueId: string | null;
	/** "Bayside Thunder U12G" or "Winter Youth Basketball". */
	from: string;
	createdAt: string;
	done: number;
	total: number;
	canManage: boolean;
	/** Goes up with each edit. */
	version: number;
	/** Staff can still change the text: nobody has signed it yet. */
	editable: boolean;
	/** On GET /forms/:id, what this family has signed (for their copies). */
	signed?: FormSigned[];
}

export interface FormTodo {
	form: Form;
	playerId: string;
	playerName: string;
	/** What the form fills in by itself for this player (formdoc AUTO_FIELDS): full name, birthdate, team. */
	auto?: { player: string; birthdate: string | null; team: string };
}

export interface FormResponse {
	id: string;
	formId: string;
	playerId: string;
	playerName: string;
	answers: Record<string, string>;
	signedName: string;
	signedBy: string | null;
	signedAt: string;
	sealed: boolean;
	/** When a public timestamp authority stamped it (null until then, or for old signatures). */
	timestampedAt: string | null;
}

/** What the public verify page says about a signed copy. */
export interface SignatureCheck {
	title: string;
	from: string;
	signedAt: string;
	record: number;
	/** The record is unchanged and still in the chain. */
	intact: boolean;
	timestamp: { time: string; authority: string } | null;
}

export interface FormStatus {
	form: Form;
	players: { playerId: string; name: string; response: FormResponse | null }[];
}

export interface Eligibility {
	bornAfter: string | null;
	bornBefore: string | null;
	ineligible: { playerId: string; name: string; birthdate: string }[];
}

// ---------- Public league pages ----------

export interface PublicGame {
	round: number;
	startsAt: string | null;
	locationName: string | null;
	home: string | null;
	away: string | null;
	homeScore: number | null;
	awayScore: number | null;
	status: 'scheduled' | 'final' | 'cancelled';
}

export interface PublicDivision {
	id: string;
	name: string;
	ageGroup: string | null;
	gender: string;
	format: 'single_elim' | 'round_robin';
	teams: string[];
	games: PublicGame[];
	standings: Standing[];
}

export interface PublicOrg {
	name: string;
	city: string | null;
	about: string | null;
	slug: string;
	/** Where the games are played (IANA): the zone most of its league teams use. */
	timeZone: string;
	leagues: { id: string; name: string; sport: string; season: string; registrationOpen: boolean; divisions: PublicDivision[] }[];
}

// ---------- Drive times ----------

export interface DriveTime {
	eventId: string;
	minutes: number;
	km: number;
	/** When to leave to arrive by the arrive-by time (or the start). */
	leaveAt: string;
	arriveBy: string;
	source: 'traffic' | 'estimate';
	from: 'device' | 'home';
}

// ---------- Private profiles, trips, scouts ----------

/** A player's private details. Only the player, their guardians and staff of teams they shared with see these. */
export interface PlayerProfile {
	playerId: string;
	firstName: string;
	lastName: string;
	email: string | null;
	phone: string | null;
	school: string | null;
	/** YYYY-MM or YYYY-MM-DD */
	gradDate: string | null;
	gpa: number | null;
	/** Instagram username, without the @. */
	instagram: string | null;
	photoUrl: string | null;
	canEdit: boolean;
	/** The player's teams and whether each can see these details (family side only). */
	teams: { id: string; name: string; sport: string; color: string; shared: boolean; /** Their number on that team. */ jersey: string | null }[];
}

/** A roster row with private details for staff; empty unless the player shared with this team. */
export interface RosterProfile {
	playerId: string;
	firstName: string;
	lastName: string;
	jersey: string | null;
	position: string | null;
	birthdate: string;
	shared: boolean;
	email: string | null;
	phone: string | null;
	school: string | null;
	gradDate: string | null;
	gpa: number | null;
	photoUrl: string | null;
}

export interface TripPerson { playerId: string; name: string }
export interface TripRoom { id: string; name: string; chaperone: string | null; playerIds: string[]; people: TripPerson[] }
export interface TripFlight {
	id: string;
	airline: string | null;
	number: string | null;
	from: string | null;
	to: string | null;
	departsAt: string | null;
	arrivesAt: string | null;
	notes: string | null;
	/** The whole team is on this flight. */
	everyone: boolean;
	playerIds: string[];
	people: TripPerson[];
}
export interface TripChaperone { name: string; phone: string | null; role: string | null }
export interface Trip {
	id: string;
	teamId: string;
	title: string;
	notes: string | null;
	hotel: { name: string | null; address: string | null; phone: string | null; checkIn: string | null; checkOut: string | null } | null;
	rooms: TripRoom[];
	flights: TripFlight[];
	chaperones: TripChaperone[];
	eventIds: string[];
	events: { id: string; startsAt: string; label: string }[];
	/** Everyone on the team, for picking rooms and flights. */
	roster: TripPerson[];
	/** Who's going (everyone unless rooms or flights name players). */
	travelers: TripPerson[];
	/** Packing list: how many travelers are done, and your own players' ticks. */
	checklist: { id: string; label: string; done: number; mine: { playerId: string; name: string; checked: boolean }[] }[];
	checkins: TripCheckin[];
	/** The charge for the trip's costs, once asked for. */
	chargeId: string | null;
	itinerary: ItineraryItem[];
	canEdit: boolean;
	updatedAt: string;
}

export interface TripCheckin { playerId: string; name: string; stage: 'departed' | 'landed' | 'hotel' | 'home'; at: string }

export interface ItineraryItem {
	kind: 'depart' | 'land' | 'checkin' | 'checkout' | 'event';
	at: string;
	title: string;
	detail: string | null;
	eventId: string | null;
	/** From the hotel, roughly, for games. */
	driveMinutes: number | null;
	leaveAt: string | null;
}

export interface ShareLink {
	id: string;
	url: string;
	recipientName: string;
	recipientOrg: string | null;
	recipientEmail: string | null;
	include: string[];
	clipIds: string[];
	note: string | null;
	views: number;
	firstViewedAt: string | null;
	lastViewedAt: string | null;
	expiresAt: string;
	active: boolean;
	createdAt: string;
}

export interface ShareableClip { id: string; title: string; eventLabel: string; date: string; seconds: number; tagged: boolean }

/** What a scout sees from a share link. */
export interface RecruitProfile {
	firstName: string;
	lastName: string;
	recipientName: string;
	note: string | null;
	photoUrl: string | null;
	school: string | null;
	gradDate: string | null;
	gpa: number | null;
	email: string | null;
	phone: string | null;
	instagram: string | null;
	teams: { name: string; sport: string; season: string; jersey: string | null; position: string | null; games: number | null; totals: { label: string; value: number }[] }[];
	clips: { id: string; title: string; label: string; date: string; playbackUrl: string | null }[];
	expiresAt: string;
}

export interface Scout {
	id: string;
	eventId: string;
	name: string;
	organization: string | null;
	title: string | null;
	email: string | null;
	notes: string | null;
}

/** A game a team has played, newest first, for "Past games" on the team page. */
export interface PastGame {
	eventId: string;
	startsAt: string;
	type: 'game' | 'tournament';
	title: string | null;
	opponent: string | null;
	homeAway: 'home' | 'away' | 'neutral' | null;
	locationName: string | null;
	/** Our score and theirs, when someone kept score (or the league recorded it). */
	us: number | null;
	them: number | null;
	/** W, L or T once the score is final; null if no score or still live. */
	result: 'W' | 'L' | 'T' | null;
	/** A game video or highlights to watch. */
	hasVideo: boolean;
}

// ---------- Bringing data in (imports) ----------

export type ImportKind = 'roster' | 'schedule' | 'form' | 'contacts' | 'payments' | 'other';
export type ImportFileStatus = 'received' | 'reading' | 'ready' | 'queued' | 'applied' | 'failed';
export type ImportStatus = 'open' | 'submitted' | 'in_progress' | 'done';

/** A player read out of a roster. Birthdates are YYYY-MM-DD. */
export interface RosterRow {
	firstName: string;
	lastName: string;
	birthdate: string | null;
	jersey: string | null;
	position: string | null;
	guardianName: string | null;
	guardianEmail: string | null;
	guardianPhone: string | null;
}

/** An event read out of a schedule, in the team's local time: date YYYY-MM-DD, times HH:MM. */
export interface ScheduleRow {
	type: EventType;
	title: string | null;
	opponent: string | null;
	homeAway: 'home' | 'away' | 'neutral' | null;
	date: string;
	start: string;
	end: string | null;
	locationName: string | null;
	address: string | null;
	notes: string | null;
}

/** A form rebuilt from a paper or PDF original. */
export interface FormDraft {
	title: string;
	body: string | null;
	fields: { label: string; type: 'text' | 'longtext' | 'yesno' | 'date' | 'checkbox'; required: boolean }[];
}

/** What we read out of a file, for the customer to check, edit and apply. */
export type ImportProposal =
	| { kind: 'roster'; rows: RosterRow[]; warnings?: string[] }
	| { kind: 'schedule'; events: ScheduleRow[]; warnings?: string[] }
	| { kind: 'form'; form: FormDraft; warnings?: string[] };

export interface ImportFile {
	id: string;
	name: string;
	type: string;
	size: number;
	/** Signed download link; null for data typed in. */
	url: string | null;
	kind: ImportKind;
	/** Who decided the kind: our parser, Claude, the person who uploaded it, or Somos Sports staff. */
	kindSource: 'rule' | 'ai' | 'person' | 'staff';
	status: ImportFileStatus;
	proposal: ImportProposal | null;
	note: string | null;
	appliedSummary: string | null;
	/** After a roster is added: the team whose families to link next. */
	familiesTeamId: string | null;
	createdAt: string;
}

export interface ImportMessage {
	id: string;
	author: string | null;
	staff: boolean;
	body: string;
	createdAt: string;
}

/** Something a person can bring data into: a team they coach, a club or an organization they run. */
export interface ImportScope {
	kind: 'team' | 'club' | 'org';
	id: string;
	name: string;
	/** Where a roster, schedule or form can go. */
	teams: { id: string; name: string }[];
	leagues: { id: string; name: string }[];
}

export interface ImportProject {
	id: string;
	scope: { kind: ImportScope['kind']; id: string; name: string };
	title: string;
	note: string | null;
	status: ImportStatus;
	createdBy: string;
	createdAt: string;
	updatedAt: string;
	files: ImportFile[];
	messages: ImportMessage[];
	/** Where things can be applied. */
	targets: { teams: { id: string; name: string }[]; leagues: { id: string; name: string }[] };
	/** Whether Claude reads simple files automatically right now. */
	autoRead: boolean;
}

export interface ImportSummary {
	id: string;
	scope: { kind: ImportScope['kind']; id: string; name: string };
	title: string;
	status: ImportStatus;
	files: number;
	ready: number;
	waiting: number;
	createdBy: string;
	createdByEmail?: string;
	updatedAt: string;
}

// ---------- Linking imported families ----------

export type LinkStatus = 'unsent' | 'invited' | 'linked' | 'declined';

/** An imported family as the coach sees it on the team's Families page. */
export interface FamilyLink {
	id: string;
	teamId: string;
	code: string;
	/** Share this however you like: it signs the family up, or links an existing account. */
	url: string;
	guardianName: string | null;
	guardianEmail: string | null;
	players: { firstName: string; lastName: string }[];
	status: LinkStatus;
	sentAt: string | null;
	linkedName: string | null;
	linkedAt: string | null;
}

/** What a parent sees when they open a family link. */
export interface FamilyLinkPreview {
	code: string;
	teamId: string;
	teamName: string;
	sport: string;
	from: string;
	status: LinkStatus;
	linkedToYou: boolean;
	/** The imported kids (first names only when signed out). */
	players: { id: string; firstName: string; lastName: string; birthdate: string }[];
	/** Your own kids, to say which imported kid is which. */
	yours: { id: string; firstName: string; lastName: string; birthdate: string; color: string }[];
	/** Imported kid id → your kid's id when they look like the same child. */
	suggested: Record<string, string | null>;
	canLink: boolean;
	/** Why this person can't link it yet (confirm your email; sent to a different address), in their language. */
	blockedReason?: string | null;
}

// ---------- Ticket sales ----------

export type TicketEventStatus = 'draft' | 'on_sale' | 'closed' | 'cancelled';

/**
 * A price tier. priceCents is what the person looking sees: the organization's
 * price for its staff, the total per ticket for buyers. Staff never see fees.
 */
export type TicketKind = 'seating' | 'admission' | 'parking';

export interface TicketTier {
	id: string;
	name: string;
	priceCents: number;
	color: string;
	/** seating: priced by section on the chart. admission: general admission by count. parking: a pass per vehicle (one type per lot). */
	kind: TicketKind;
	/** How many of an admission or parking type can sell (a lot's spaces); null for no limit of its own. */
	capacity: number | null;
	description: string | null;
	/** On the sale page: how many are left of an admission or parking type (null when unlimited, or for seating). */
	available?: number | null;
}

export interface TicketEventSummary {
	id: string;
	orgId: string;
	orgName: string;
	venueId: string;
	venueName: string;
	title: string;
	startsAt: string;
	doorsAt: string | null;
	status: TicketEventStatus;
	/** The public sale page is /t/{code}. */
	code: string;
	matchId: string | null;
	/** Admission tickets sold (seats and general admission), and how many are on sale in all (null when unlimited). */
	sold: number;
	capacity: number | null;
	parkingSold: number;
	parkingCapacity: number;
	/** Whether the venue has a seating chart with sections. */
	hasChart: boolean;
}

export interface TicketOrderSummary {
	id: string;
	buyerName: string;
	buyerEmail: string;
	status: 'pending' | 'paid' | 'expired' | 'cancelled' | 'refunded';
	count: number;
	/** The organization's take (its prices), never the buyer's total. */
	priceCents: number;
	createdAt: string;
	paidAt: string | null;
}

export type SupplyKind = 'wristband' | 'badge' | 'card' | 'lanyard';
export type SupplyStatus = 'submitted' | 'quoted' | 'ordered' | 'shipped' | 'done' | 'cancelled';

/** Wristbands, badges, cards or lanyards an organization asked Somos Sports to order for an event. */
export interface SupplyRequest {
	id: string;
	ticketEventId: string;
	kind: SupplyKind;
	/** Depends on kind, e.g. tyvek, silicone, fabric; "not_sure" lets staff suggest one. */
	material: string;
	nfc: boolean;
	quantity: number;
	/** YYYY-MM-DD */
	needBy: string;
	design: string;
	shipName: string;
	shipAddress: string;
	contactName: string;
	contactEmail: string;
	contactPhone: string;
	billing: 'payout' | 'invoice';
	notes: string | null;
	status: SupplyStatus;
	/** What Somos Sports staff told them (a quote, tracking). */
	staffNote: string | null;
	requestedBy: string | null;
	createdAt: string;
	updatedAt: string;
}

/** The staff console's view: the request plus the event and organization it's for. */
export interface OpsSupplyRequest extends SupplyRequest {
	orgId: string;
	orgName: string;
	event: { title: string; startsAt: string; venueName: string; sold: number; capacity: number | null };
}

export interface TicketEventDetail extends TicketEventSummary {
	description: string | null;
	maxPerOrder: number;
	/** An optional cap on all general admission. */
	admissionCapacity: number | null;
	venue: VenueDetail;
	tiers: TicketTier[];
	/** sectionId → tierId; sections left out aren't on sale. */
	sectionTiers: Record<string, string>;
	/** seatId → tierId (a different price) or null (not on sale). */
	seatTiers: Record<string, string | null>;
	sales: { tierId: string | null; name: string; sold: number; priceCents: number }[];
	/** What the organization has taken in (its prices). */
	grossCents: number;
	orders: TicketOrderSummary[];
	canManage: boolean;
	/** Admins, ticketing staff and scanners can check tickets in. */
	canScan: boolean;
	checkedIn: number;
	/** Whether this server can take card payments (or test ones in development). */
	paymentsReady: boolean;
	/** Wristbands and badges they've asked us to order (admins and ticketing staff only). */
	supplyRequests: SupplyRequest[];
}

export interface PublicTicketSeat extends VenueSeat {
	tierId: string | null;
	taken: boolean;
}

export interface PublicTicketSection {
	id: string;
	name: string;
	kind: 'reserved' | 'ga';
	color: string;
	points: ChartPoint[];
	tierId: string | null;
	/** Tickets left: open seats, or general-admission spots. */
	available: number;
	seats: PublicTicketSeat[];
}

/** The public sale page: what anyone sees at /t/{code}. Prices are buyer totals. */
export interface PublicTicketEvent {
	code: string;
	title: string;
	description: string | null;
	orgName: string;
	venueName: string;
	venueAddress: string | null;
	startsAt: string;
	doorsAt: string | null;
	/** Where the event happens (IANA), so times read the same for every visitor and on the server. */
	timeZone: string;
	status: TicketEventStatus;
	maxPerOrder: number;
	onSale: boolean;
	imageUrl: string | null;
	imageWidth: number | null;
	imageHeight: number | null;
	tiers: TicketTier[];
	sections: PublicTicketSection[];
	/** General admission left across all admission types when the event has a cap; null when not capped. */
	admissionLeft: number | null;
}

/** A buyer's order. Amounts are what the buyer pays. */
export interface TicketOrder {
	id: string;
	code: string;
	status: TicketOrderSummary['status'];
	eventTitle: string;
	orgName: string;
	venueName: string;
	venueAddress: string | null;
	startsAt: string;
	/** Where the event happens (IANA). */
	timeZone: string;
	buyerName: string;
	buyerEmail: string;
	totalCents: number;
	holdUntil: string;
	items: {
		id: string;
		kind: 'admission' | 'parking';
		label: string;
		/** The section, or for chartless tickets and parking the ticket type (e.g. "Adult", "Lot A"). */
		sectionName: string;
		row: string | null;
		seat: string | null;
		tierName: string;
		priceCents: number;
		/** What the ticket's QR code holds, once paid; only ever sent to the buyer. */
		qr: string | null;
		/** Apple Wallet pass (when the server has Apple Wallet set up). */
		appleWalletUrl: string | null;
		/** "Save to Google Wallet" (when the server has Google Wallet set up). */
		googleWalletUrl: string | null;
		checkedInAt: string | null;
	}[];
	/** All the tickets as a PDF, once paid. */
	pdfUrl: string | null;
}

/** Returned when an order is placed: where to send the buyer to pay, and the key to view the order. */
export interface PlacedOrder {
	orderId: string;
	token: string;
	/** Stripe Checkout, or straight to the order page when nothing is owed or payments are in test mode. */
	url: string;
	status: TicketOrderSummary['status'];
}

// ---------- Scanning ----------

/** An event staff can check tickets in for. */
export interface ScanEvent {
	id: string;
	orgName: string;
	title: string;
	startsAt: string;
	venueName: string;
	status: TicketEventStatus;
	sold: number;
	checkedIn: number;
	parkingSold: number;
	parkingIn: number;
}

/** What the gate is scanning: people coming in, or cars into parking. */
export type ScanMode = 'entry' | 'parking';

export type ScanOutcome = 'admitted' | 'already_used' | 'wrong_event' | 'wrong_kind' | 'void' | 'event_cancelled' | 'not_found';

/** What the gate shows after a scan. message says why, in the scanner's language. */
export interface ScanResult {
	result: ScanOutcome;
	ok: boolean;
	message: string;
	ticket: {
		id: string;
		short: string;
		label: string;
		tierName: string;
		holder: string;
		accessible: boolean;
		kind: 'admission' | 'parking';
	} | null;
	/** The mode scanned; sold and checkedIn count that kind (people, or cars). */
	mode: ScanMode;
	/** For a ticket already used: when, by whom and at which gate. */
	checkedInAt: string | null;
	checkedInBy: string | null;
	gate: string | null;
	sold: number;
	checkedIn: number;
}

export interface ScanLogEntry {
	id: string;
	kind: 'admission' | 'parking' | null;
	result: ScanOutcome | 'undone';
	label: string | null;
	holder: string | null;
	gate: string | null;
	by: string | null;
	at: string;
}

/** Schedule search results: upcoming soonest first, then past latest first. */
export interface EventSearch {
	upcoming: TeamEvent[];
	past: TeamEvent[];
}
