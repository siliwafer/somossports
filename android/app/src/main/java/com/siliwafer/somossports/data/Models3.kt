package com.siliwafer.somossports.data

import kotlinx.serialization.Serializable

// Private player profiles, trips and scouts. Same shapes as the web app's src/lib/types.ts.

@Serializable data class ProfileTeam(val id: String, val name: String, val sport: String, val color: String, val shared: Boolean, val jersey: String? = null)

/** A player's private details: only the player, their family, and staff of teams they shared with see these. */
@Serializable data class PlayerProfile(
    val playerId: String, val firstName: String, val lastName: String,
    val email: String? = null, val phone: String? = null, val school: String? = null,
    val gradDate: String? = null, val gpa: Double? = null, val photoUrl: String? = null,
    /** Instagram username, without the @. */
    val instagram: String? = null,
    val canEdit: Boolean, val teams: List<ProfileTeam> = emptyList(),
)

@Serializable data class RosterProfile(
    val playerId: String, val firstName: String, val lastName: String,
    val jersey: String? = null, val position: String? = null, val birthdate: String, val shared: Boolean,
    val email: String? = null, val phone: String? = null, val school: String? = null,
    val gradDate: String? = null, val gpa: Double? = null, val photoUrl: String? = null,
)

@Serializable data class TripPerson(val playerId: String, val name: String)
@Serializable data class TripRoom(val id: String, val name: String, val chaperone: String? = null, val playerIds: List<String> = emptyList(), val people: List<TripPerson> = emptyList())
@Serializable data class TripFlight(
    val id: String, val airline: String? = null, val number: String? = null, val from: String? = null, val to: String? = null,
    val departsAt: String? = null, val arrivesAt: String? = null, val notes: String? = null,
    val everyone: Boolean = true, val playerIds: List<String> = emptyList(), val people: List<TripPerson> = emptyList(),
)
@Serializable data class TripChaperone(val name: String, val phone: String? = null, val role: String? = null)
@Serializable data class TripHotel(val name: String? = null, val address: String? = null, val phone: String? = null, val checkIn: String? = null, val checkOut: String? = null)
@Serializable data class TripEventRef(val id: String, val startsAt: String, val label: String)
@Serializable data class Trip(
    val id: String, val teamId: String, val title: String, val notes: String? = null,
    val hotel: TripHotel? = null, val rooms: List<TripRoom> = emptyList(), val flights: List<TripFlight> = emptyList(),
    val chaperones: List<TripChaperone> = emptyList(), val eventIds: List<String> = emptyList(),
    val events: List<TripEventRef> = emptyList(), val roster: List<TripPerson> = emptyList(),
    val travelers: List<TripPerson> = emptyList(), val checklist: List<TripCheckItem> = emptyList(),
    val checkins: List<TripCheckin> = emptyList(), val chargeId: String? = null, val itinerary: List<ItineraryItem> = emptyList(),
    val canEdit: Boolean = false, val updatedAt: String,
)
@Serializable data class TripCheckMine(val playerId: String, val name: String, val checked: Boolean)
@Serializable data class TripCheckItem(val id: String, val label: String, val done: Int, val mine: List<TripCheckMine> = emptyList())
@Serializable data class TripCheckin(val playerId: String, val name: String, val stage: String, val at: String)
@Serializable data class ItineraryItem(val kind: String, val at: String, val title: String, val detail: String? = null, val eventId: String? = null, val driveMinutes: Int? = null, val leaveAt: String? = null)
@Serializable data class ProfileLink(val id: String, val url: String, val recipientName: String, val recipientOrg: String? = null, val recipientEmail: String? = null, val views: Int = 0, val lastViewedAt: String? = null, val active: Boolean = true)
@Serializable data class ShareableClip(val id: String, val title: String, val eventLabel: String, val seconds: Int, val tagged: Boolean = false)
@Serializable data class ScoutOption(val id: String, val name: String, val organization: String? = null, val email: String? = null, val event: String)
@Serializable data class SentCount(val sent: Int)
@Serializable data class TripEnvelope(val trip: Trip? = null)

@Serializable data class Scout(
    val id: String, val eventId: String, val name: String,
    val organization: String? = null, val title: String? = null, val email: String? = null, val notes: String? = null,
)
@Serializable data class ScoutList(val scouts: List<Scout>, val canEdit: Boolean)
