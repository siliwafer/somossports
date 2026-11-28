package com.siliwafer.somossports.data

import kotlinx.serialization.Serializable

/** A venue an organization runs, with its seating chart. Chart positions are fractions (0..1) of the image. */
@Serializable data class VenueSummary(
    val id: String, val orgId: String, val name: String, val address: String? = null,
    val capacity: Int, val sectionCount: Int, val hasChart: Boolean,
)
@Serializable data class VenueSeat(val id: String, val row: String, val seat: String, val x: Double, val y: Double, val accessible: Boolean = false)
@Serializable data class VenueSection(
    val id: String, val name: String,
    /** "reserved" or "ga" (general admission). */
    val kind: String,
    val color: String, val points: List<List<Double>>, val capacity: Int, val seats: List<VenueSeat>,
) { val isGA get() = kind == "ga" }
@Serializable data class VenueDetail(
    val id: String, val orgId: String, val orgName: String, val name: String, val address: String? = null,
    val capacity: Int, val sectionCount: Int, val hasChart: Boolean,
    val imageUrl: String? = null, val imageWidth: Int? = null, val imageHeight: Int? = null,
    val sections: List<VenueSection>, val canManage: Boolean,
)
