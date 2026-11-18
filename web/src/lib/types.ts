/**
 * API data shapes (JSON, camelCase). These mirror docs/API.md and are
 * re-declared as Codable structs on iOS and @Serializable classes on Android.
 */

export type Tier = 'child' | 'teen' | 'adult';
export type EventType = 'game' | 'practice' | 'tournament' | 'event';
export type RsvpStatus = 'yes' | 'no' | 'maybe';
export type FeedScope = 'household' | 'player' | 'team' | 'mine';
export type ChannelKind = 'team' | 'parents' | 'announcements' | 'direct';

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
	preferences: { notifyChanges: boolean; notifyChat: boolean; notifyReminders: boolean };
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

export interface Team extends TeamSummary {
	timezone: string;
	roster: RosterEntry[];
	staff: { userId: string; name: string; role: 'coach' | 'manager' }[];
	familyInviteCode: string | null;
	staffInviteCode: string | null;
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
	read: boolean;
	createdAt: string;
}

export interface Contact {
	id: string;
	name: string;
	relation: string;
	tier: Tier;
}
