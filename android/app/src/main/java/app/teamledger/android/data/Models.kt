package app.teamledger.android.data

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
    val preferences: Preferences,
)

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
    val updatedAt: String,
) {
    val isCancelled get() = status == "cancelled"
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
) {
    val isCancelled get() = status == "cancelled"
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
) {
    val hasGuardianCopy get() = members?.any { it.reason == "guardian_copy" } == true
    val title get() = if (kind == "direct") name else "${teamName.orEmpty()} · $name"
}

@Serializable data class Message(
    val id: String, val seq: Long, val channelId: String,
    val senderId: String? = null, val senderName: String? = null,
    val body: String, val system: Boolean, val createdAt: String,
)

@Serializable data class Contact(val id: String, val name: String, val relation: String, val tier: String)

@Serializable data class CalendarFeed(
    val id: String, val name: String, val scope: String, val scopeId: String? = null, val alarmMinutes: Int,
    val httpsUrl: String, val webcalUrl: String, val googleUrl: String, val outlookUrl: String, val lastFetchedAt: String? = null,
)

@Serializable data class AppNotification(
    val id: String, val kind: String, val title: String, val body: String,
    val eventId: String? = null, val read: Boolean, val createdAt: String,
)
@Serializable data class NotificationsResponse(val unread: Int, val items: List<AppNotification>)
@Serializable data class InviteCode(val code: String)
@Serializable data class AcceptResult(val teamId: String? = null, val householdId: String? = null)
