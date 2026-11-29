package com.siliwafer.somossports.data

import com.siliwafer.somossports.ui.tr

import kotlinx.serialization.Serializable

// Mirrors web/src/lib/types.ts and docs/API.md. Timestamps are ISO 8601 strings (UTC).

@Serializable data class Preferences(val notifyChanges: Boolean, val notifyChat: Boolean, val notifyReminders: Boolean)

@Serializable data class User(
    val id: String,
    val email: String,
    val name: String,
    val householdId: String? = null,
    val playerId: String? = null,
    /** False until the address is confirmed from the emailed link. */
    val emailVerified: Boolean = false,
    val tier: String,
    val isGuardian: Boolean,
    val canMessage: Boolean,
    /** Chosen language (en, es, zh), or null to follow the device. */
    val locale: String? = null,
    val preferences: Preferences,
    /** The app icon they picked ("classic", "soccer"…). */
    val appIcon: String = "classic",
) {
    /** A kid's or teen's own login: joining teams, payments, subbing and leagues are for their parents. */
    val isKidLogin: Boolean get() = playerId != null && tier != "adult"
}

@Serializable data class ClubRef(val id: String, val name: String, val roles: List<String>)
@Serializable data class MeResponse(val user: User, val clubs: List<ClubRef>)
@Serializable data class AuthResponse(val token: String, val user: User)

@Serializable data class PlayerTeam(val id: String, val name: String, val sport: String, val jersey: String? = null)

@Serializable data class Player(
    val id: String,
    val householdId: String,
    val firstName: String,
    val lastName: String,
    val birthdate: String,
    val age: Int,
    val tier: String,
    val color: String,
    val hasLogin: Boolean,
    val loginEmail: String? = null,
    val consentVerified: Boolean,
    /** An under-13 login is waiting for the guardian to confirm consent by email. */
    val consentPending: Boolean = false,
    val teams: List<PlayerTeam>,
)

@Serializable data class Guardian(val id: String, val name: String, val email: String, val phone: String? = null)
@Serializable data class Household(val id: String, val name: String, val guardians: List<Guardian>, val players: List<Player>)

@Serializable data class TeamSummary(
    val id: String,
    val name: String,
    val sport: String,
    val season: String,
    val ageGroup: String? = null,
    val color: String,
    val clubId: String? = null,
    val clubName: String? = null,
    val access: String,
    val canManage: Boolean,
    val myPlayerIds: List<String>,
    val rosterCount: Int,
    /** Open join requests from Discover (coaches only). */
    val pendingRequests: Int = 0,
)

@Serializable data class NamedRef(val id: String, val name: String)
@Serializable data class RosterEntry(
    val playerId: String, val firstName: String, val lastName: String,
    val jersey: String? = null, val position: String? = null, val age: Int, val guardians: List<NamedRef>,
)
@Serializable data class StaffEntry(val userId: String, val name: String, val role: String)

@Serializable data class Team(
    val id: String,
    val name: String,
    val sport: String,
    val season: String,
    val ageGroup: String? = null,
    val color: String,
    val clubName: String? = null,
    val access: String,
    val canManage: Boolean,
    val timezone: String,
    val roster: List<RosterEntry>,
    val staff: List<StaffEntry>,
    val familyInviteCode: String? = null,
    val staffInviteCode: String? = null,
    /** Whether the staff code makes coaches or team managers. */
    val staffInviteRole: String? = null,
    /** Whether families may post clips of this team's games publicly. */
    val publicClips: Boolean = false,
    /** Families an import brought in (coaches only): how many have linked an account. */
    val families: com.siliwafer.somossports.ui.screens.TeamFamilies? = null,
    val myPlayerIds: List<String> = emptyList(),
    val listed: Boolean = false,
    val recruiting: Boolean = true,
    val level: String = "rec",
    val gender: String? = null,
    val city: String? = null,
    val about: String? = null,
    val pendingRequests: Int = 0,
)

@Serializable data class JoinRequestStatus(val playerId: String, val status: String)

/** A team as Discover shows it: its own details, never its players. */
@Serializable data class DiscoverTeam(
    val id: String,
    val name: String,
    val sport: String,
    val season: String,
    val ageGroup: String? = null,
    val gender: String? = null,
    val level: String,
    val city: String? = null,
    val about: String? = null,
    val color: String,
    val clubName: String? = null,
    val recruiting: Boolean,
    val rosterCount: Int,
    val coaches: List<String>,
    val myPlayerIds: List<String>,
    val requests: List<JoinRequestStatus>,
) {
    fun pending(playerId: String) = requests.any { it.playerId == playerId && it.status == "pending" }
}

@Serializable data class SportCount(val id: String, val label: String, val count: Int)
@Serializable data class DiscoverResponse(val teams: List<DiscoverTeam>, val sports: List<SportCount>)

@Serializable data class JoinRequest(
    val id: String,
    val teamId: String,
    val playerId: String,
    val playerName: String,
    val age: Int,
    val requestedBy: String? = null,
    val message: String? = null,
    val status: String,
    val createdAt: String,
)

@Serializable data class EventPlayer(val id: String, val firstName: String, val color: String, val rsvp: String? = null, val canRsvp: Boolean)
@Serializable data class Conflict(val eventId: String, val displayTitle: String)

@Serializable data class TeamEvent(
    val id: String,
    val teamId: String,
    val teamName: String,
    val teamColor: String,
    val sport: String,
    val type: String,
    val title: String? = null,
    val opponent: String? = null,
    val homeAway: String? = null,
    val startsAt: String,
    val endsAt: String,
    val arriveAt: String? = null,
    val locationName: String? = null,
    val address: String? = null,
    val mapsUrl: String? = null,
    val notes: String? = null,
    val status: String,
    val cancelReason: String? = null,
    val displayTitle: String,
    val players: List<EventPlayer>,
    val conflicts: List<Conflict>,
    val drivers: List<String>,
    val canManage: Boolean,
    /** League game: the match this is one side of. */
    val matchId: String? = null,
    /** One of your players is subbing on another team's event. */
    val asSub: Boolean = false,
    /** The trip (hotel, rooms, flights) the team posted for this event. */
    val tripId: String? = null,
    /** A trip was posted, or it's over three hours' drive from home. */
    val travel: Boolean = false,
    /** Rough drive from home in minutes, when both addresses are known. */
    val driveMinutes: Int? = null,
    val updatedAt: String,
) {
    val isCancelled get() = status == "cancelled"
    /** Replies close once it starts. */
    val hasStarted get() = !java.time.Instant.parse(startsAt).isAfter(java.time.Instant.now())
}

@Serializable data class RsvpRow(
    val playerId: String, val firstName: String, val lastName: String,
    val status: String? = null, val note: String? = null, val present: Boolean? = null,
)
@Serializable data class RideSeat(val playerId: String, val firstName: String)
@Serializable data class Ride(
    val id: String, val driverId: String, val driverName: String, val direction: String,
    val seats: Int, val note: String? = null, val passengers: List<RideSeat>, val seatsLeft: Int, val isMine: Boolean,
)
@Serializable data class RsvpCounts(val yes: Int, val no: Int, val maybe: Int, val none: Int)

@Serializable data class EventDetail(
    val id: String,
    val teamId: String,
    val teamName: String,
    val teamColor: String,
    val sport: String,
    val type: String,
    val title: String? = null,
    val opponent: String? = null,
    val homeAway: String? = null,
    val startsAt: String,
    val endsAt: String,
    val arriveAt: String? = null,
    val locationName: String? = null,
    val address: String? = null,
    val mapsUrl: String? = null,
    val notes: String? = null,
    val status: String,
    val cancelReason: String? = null,
    val displayTitle: String,
    val players: List<EventPlayer>,
    val conflicts: List<Conflict>,
    val drivers: List<String>,
    val canManage: Boolean,
    val rsvps: List<RsvpRow>,
    val counts: RsvpCounts,
    val rides: List<Ride>,
    val canDrive: Boolean,
    val matchId: String? = null,
    val asSub: Boolean = false,
    val tripId: String? = null,
    val travel: Boolean = false,
    val driveMinutes: Int? = null,
) {
    val isCancelled get() = status == "cancelled"
    /** Replies close once it starts. */
    val hasStarted get() = !java.time.Instant.parse(startsAt).isAfter(java.time.Instant.now())
}

@Serializable data class LastMessage(val body: String, val senderName: String? = null, val createdAt: String)
@Serializable data class ChannelMember(val id: String, val name: String, val reason: String)
@Serializable data class Channel(
    val id: String,
    val teamId: String? = null,
    val teamName: String? = null,
    val kind: String,
    val name: String,
    val canPost: Boolean,
    val unread: Int,
    val lastMessage: LastMessage? = null,
    val members: List<ChannelMember>? = null,
    val notice: String? = null,
    val minors: Boolean = false,
) {
    val hasGuardianCopy get() = members?.any { it.reason == "guardian_copy" } == true
    val title get() = if (kind == "direct") name else "${teamName.orEmpty()} · $name"
}

@Serializable data class Message(
    val id: String, val seq: Long, val channelId: String,
    val senderId: String? = null, val senderName: String? = null,
    val body: String, val system: Boolean, val createdAt: String,
    val deleted: Boolean = false,
    /** Photos and documents sent with the message. */
    val attachments: List<Attachment> = emptyList(),
) {
    val photos get() = attachments.filter { it.kind == "photo" }
    val files get() = attachments.filter { it.kind == "file" }
}

/** A photo or document sent in chat. `url` is signed and works for a day. */
@Serializable data class Attachment(val id: String, val kind: String, val name: String, val type: String, val size: Long, val url: String)

/** A conversation's info screen: what's been shared, then who's in it. */
@Serializable data class ChannelInfo(val photos: List<SharedFile>, val files: List<SharedFile>, val links: List<SharedLink>, val members: List<InfoMember>)
@Serializable data class SharedFile(
    val id: String, val kind: String, val name: String, val type: String, val size: Long, val url: String,
    val messageId: String, val senderName: String? = null, val createdAt: String,
) { val attachment get() = Attachment(id, kind, name, type, size, url) }
@Serializable data class SharedLink(val url: String, val title: String, val path: String? = null, val messageId: String, val senderName: String? = null, val createdAt: String)
@Serializable data class InfoMember(val id: String, val name: String, val role: String, val you: Boolean)

/** Who you are and your teams, saved so the app opens signed in without a connection. */
@Serializable data class AccountSnapshot(
    val user: User, val clubs: List<ClubRef>, val household: Household? = null, val teams: List<TeamSummary>, val roles: MyRoles? = null,
)

@Serializable data class Contact(val id: String, val name: String, val relation: String, val tier: String)

@Serializable data class CalendarFeed(
    val id: String, val name: String, val scope: String, val scopeId: String? = null, val alarmMinutes: Int,
    val httpsUrl: String, val webcalUrl: String, val googleUrl: String, val outlookUrl: String, val lastFetchedAt: String? = null,
)

@Serializable data class AppNotification(
    val id: String, val kind: String, val title: String, val body: String,
    val eventId: String? = null, val read: Boolean, val createdAt: String,
    /** The page this opens, e.g. /forms/frm_1?player=ply_2. */
    val path: String? = null,
)
@Serializable data class NotificationsResponse(val unread: Int, val items: List<AppNotification>)
@Serializable data class InviteCode(val code: String)
@Serializable data class AcceptResult(val teamId: String? = null, val householdId: String? = null)


// ---------- Today ----------

@Serializable data class LiveNow(val streamId: String, val eventId: String, val title: String, val teamName: String, val teamColor: String, val startedBy: String? = null, val startedAt: String)
@Serializable data class TodayPending(val joinRequests: Int, val subOffers: Int, val refRequests: Int, val divisionRequests: Int)
@Serializable data class TodayEvent(
    val id: String, val teamId: String, val teamName: String, val teamColor: String, val sport: String, val type: String,
    val displayTitle: String, val startsAt: String, val endsAt: String, val arriveAt: String? = null, val locationName: String? = null,
    val mapsUrl: String? = null, val status: String, val players: List<EventPlayer> = emptyList(),
    val liveStreams: Int, val recordings: Int, val canGoLive: Boolean, val asSub: Boolean,
    val score: LiveScore? = null,
)
@Serializable data class TodayResponse(val events: List<TodayEvent>, val refGames: List<RefGame>, val liveNow: List<LiveNow>, val openSubRequests: Int, val pending: TodayPending, val needs: List<NeedsAnswer> = emptyList(), val kids: List<KidRef> = emptyList(), val scanEvents: List<ScanEvent> = emptyList())

// ---------- Refs ----------

@Serializable data class RefProfile(val userId: String, val name: String, val sports: List<String>, val city: String? = null, val bio: String? = null, val available: Boolean)
@Serializable data class RosterPlayer(val firstName: String, val lastName: String, val jersey: String? = null)
@Serializable data class RefTeam(val id: String, val name: String, val color: String, val coaches: List<String>, val roster: List<RosterPlayer>)
@Serializable data class OtherRef(val name: String, val role: String)
@Serializable data class RefGame(
    val assignmentId: String, val role: String, val status: String, val assignedBy: String? = null, val orgName: String? = null, val note: String? = null,
    val sport: String, val title: String, val startsAt: String, val endsAt: String, val locationName: String? = null, val address: String? = null,
    val mapsUrl: String? = null, val teams: List<RefTeam>, val otherRefs: List<OtherRef>,
)
@Serializable data class RefsMe(val profile: RefProfile? = null, val games: List<RefGame>)
@Serializable data class EventRef(val id: String, val userId: String, val name: String, val role: String, val status: String)

// ---------- Subs ----------

@Serializable data class SubOffer(val id: String, val playerId: String, val playerName: String, val age: Int, val offeredBy: String? = null, val message: String? = null, val status: String, val createdAt: String)
@Serializable data class SubRequest(
    val id: String, val eventId: String, val teamId: String, val teamName: String, val teamColor: String, val sport: String,
    val ageGroup: String? = null, val gender: String? = null, val city: String? = null, val title: String, val startsAt: String, val endsAt: String,
    val locationName: String? = null, val spots: Int, val filled: Int, val position: String? = null, val note: String? = null,
    val status: String, val offers: List<SubOffer>, val canDecide: Boolean,
)

// ---------- Game video ----------

@Serializable data class StreamMarker(val id: String, val atSeconds: Double, val kind: String, val label: String? = null, val playerId: String? = null, val playerName: String? = null, val visibility: String, val createdBy: String? = null, val mine: Boolean)
@Serializable data class Clip(
    val id: String, val streamId: String, val eventId: String, val startSeconds: Double, val endSeconds: Double, val title: String? = null,
    val status: String, val playbackUrl: String? = null, val downloadUrl: String? = null, val createdBy: String? = null, val createdAt: String,
)
@Serializable data class Ingest(val rtmpUrl: String? = null, val streamKey: String? = null, val whipUrl: String? = null)
@Serializable data class GameStream(
    val id: String, val eventId: String, val title: String? = null, val startedBy: String? = null, val status: String, val startedAt: String,
    val endedAt: String? = null, val durationSeconds: Double? = null, val playbackUrl: String? = null, val ingest: Ingest? = null, val mine: Boolean,
    val markers: List<StreamMarker>, val clips: List<Clip>,
)
@Serializable data class VideoPlayerRef(val id: String, val firstName: String, val mine: Boolean)
@Serializable data class GameVideo(
    val eventId: String, val title: String, val teamId: String, val sport: String, val startsAt: String, val endsAt: String,
    val canGoLive: Boolean, val goLiveReason: String? = null, val canTag: Boolean, val streamingAvailable: Boolean, val provider: String? = null,
    val streams: List<GameStream>, val players: List<VideoPlayerRef>,
)
@Serializable data class ProfilePost(val id: String, val userId: String, val userName: String, val caption: String? = null, val visibility: String, val clip: Clip, val eventTitle: String, val createdAt: String, val mine: Boolean, val canRemove: Boolean = false)
@Serializable data class Profile(val userId: String, val name: String, val householdName: String? = null, val isRef: Boolean, val posts: List<ProfilePost>)

// ---------- Organizations ----------

@Serializable data class OrgSummary(val id: String, val name: String, val kind: String, val city: String? = null, val about: String? = null, val roles: List<String>, val leagueCount: Int)
@Serializable data class DivisionTeam(val teamId: String, val name: String, val color: String, val status: String, val seed: Int? = null, val wins: Int, val losses: Int, val ties: Int, val mine: Boolean, val ineligible: Int = 0, val fee: String? = null)
@Serializable data class MatchSide(val teamId: String? = null, val name: String? = null, val color: String? = null, val score: Int? = null)
@Serializable data class MatchRef(val id: String? = null, val userId: String, val name: String, val role: String, val status: String)
@Serializable data class LeagueMatch(
    val id: String, val divisionId: String, val round: Int, val slot: Int, val roundName: String, val home: MatchSide, val away: MatchSide,
    val startsAt: String? = null, val endsAt: String? = null, val locationName: String? = null, val address: String? = null,
    val status: String, val winnerTeamId: String? = null, val refs: List<MatchRef>,
) {
    val bothKnown get() = home.teamId != null && away.teamId != null
    fun label(side: MatchSide) = side.name ?: if (status == "final" && side.teamId == null) tr("Bye") else tr("TBD")
}
@Serializable data class Division(
    val id: String, val leagueId: String, val name: String, val ageGroup: String? = null, val gender: String, val format: String,
    val maxTeams: Int? = null, val teams: List<DivisionTeam>, val matches: List<LeagueMatch>, val scheduled: Boolean,
    val feeCents: Int? = null, val bornAfter: String? = null, val bornBefore: String? = null, val standings: List<StandingRow> = emptyList(), val freeAgents: Int = 0,
)
@Serializable data class League(val id: String, val orgId: String, val orgName: String, val name: String, val sport: String, val season: String, val registrationOpen: Boolean, val divisions: List<Division>, val canManage: Boolean, val forms: List<LeagueForm>? = null)
/** A league-wide form (waiver) and how many players have signed it: for organization admins. */
@Serializable data class LeagueForm(val id: String, val kind: String, val title: String, val done: Int, val total: Int)
@Serializable data class OrgStaff(val userId: String, val name: String, val role: String)
@Serializable data class OrgDetail(
    val id: String, val name: String, val kind: String, val city: String? = null, val about: String? = null, val roles: List<String>,
    val leagueCount: Int, val leagues: List<League>, val canManage: Boolean, val staff: List<OrgStaff>,
    val isAdmin: Boolean = false, val slug: String? = null, val public: Boolean = false,
    /** Admins and ticketing staff run venues and ticket sales; scanners (and they) check tickets in. */
    val canTicket: Boolean = false, val canScan: Boolean = false, val venues: List<VenueSummary> = emptyList(),
    val playerFee: OrgPlayerFee? = null,
)
/** An organization's per-player registration: one payment covers any of its teams until [until]. [charge] is for admins only. */
@Serializable data class OrgPlayerFee(val feeCents: Int? = null, val until: String? = null, val charge: Charge? = null) {
    val isActive get() = feeCents != null && until != null && java.time.Instant.parse(until).isAfter(java.time.Instant.now())
}
@Serializable data class TeamDivision(val divisionId: String, val divisionName: String, val leagueName: String, val orgName: String, val status: String? = null)

@kotlinx.serialization.Serializable data class RemindResult(val players: Int, val people: Int, val posted: Boolean)

/** A game a team has played, for "Past games" on the team page. */
@kotlinx.serialization.Serializable data class PastGame(
    val eventId: String, val startsAt: String, val type: String, val title: String? = null, val opponent: String? = null,
    val homeAway: String? = null, val locationName: String? = null, val us: Int? = null, val them: Int? = null,
    /** W, L or T once the score is final. */
    val result: String? = null, val hasVideo: Boolean = false,
)
