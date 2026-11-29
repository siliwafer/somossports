package com.siliwafer.somossports.data

import kotlinx.serialization.Serializable

/** A price tier. priceCents is what the viewer sees: the organization's price for staff, the total per ticket for buyers. */
@Serializable data class TicketTier(
    val id: String, val name: String, val priceCents: Int, val color: String,
    /** seating (priced by section), admission (general admission by count) or parking (a pass per vehicle). */
    val kind: String = "seating",
    /** How many of an admission or parking type can sell; null for no limit of its own. */
    val capacity: Int? = null, val description: String? = null,
    /** On the sale page: how many are left (null when unlimited, or for seating). */
    val available: Int? = null,
)

@Serializable data class TicketEventSummary(
    val id: String, val orgId: String, val orgName: String, val venueId: String, val venueName: String, val title: String,
    val startsAt: String, val doorsAt: String? = null,
    /** draft, on_sale, closed or cancelled. */
    val status: String, val code: String, val matchId: String? = null, val sold: Int,
    /** null when general admission has no limit. */
    val capacity: Int? = null, val parkingSold: Int = 0, val parkingCapacity: Int = 0, val hasChart: Boolean = true,
)

/** priceCents is the organization's take, never the buyer's total. */
@Serializable data class TicketOrderSummary(
    val id: String, val buyerName: String, val buyerEmail: String, val status: String, val count: Int, val priceCents: Int,
    val createdAt: String, val paidAt: String? = null,
)
@Serializable data class TicketSale(val tierId: String? = null, val name: String, val sold: Int, val priceCents: Int)

@Serializable data class TicketEventDetail(
    val id: String, val orgId: String, val orgName: String, val venueName: String, val title: String,
    val startsAt: String, val doorsAt: String? = null, val status: String, val code: String, val sold: Int, val capacity: Int? = null,
    val parkingSold: Int = 0, val parkingCapacity: Int = 0, val hasChart: Boolean = true, val admissionCapacity: Int? = null,
    val description: String? = null, val maxPerOrder: Int, val venue: VenueDetail, val tiers: List<TicketTier>,
    val sectionTiers: Map<String, String>, val seatTiers: Map<String, String?>, val sales: List<TicketSale>, val grossCents: Int,
    val orders: List<TicketOrderSummary>, val canManage: Boolean, val paymentsReady: Boolean,
    val canScan: Boolean = false, val checkedIn: Int = 0,
    /** Wristbands and badges they've asked us to order (admins and ticketing staff only). */
    val supplyRequests: List<SupplyRequest> = emptyList(),
)

/** Wristbands, badges, cards or lanyards an organization asked Somos Sports to order for an event. */
@Serializable data class SupplyRequest(
    val id: String, val kind: String, val material: String, val nfc: Boolean = false, val quantity: Int,
    /** YYYY-MM-DD */
    val needBy: String, val status: String, val staffNote: String? = null,
)

@Serializable data class PublicTicketSeat(val id: String, val row: String, val seat: String, val x: Double, val y: Double, val accessible: Boolean = false, val tierId: String? = null, val taken: Boolean = false)
@Serializable data class PublicTicketSection(
    val id: String, val name: String, val kind: String, val color: String, val points: List<List<Double>>, val tierId: String? = null,
    val available: Int, val seats: List<PublicTicketSeat>,
) { val isGA get() = kind == "ga" }

/** The public sale page. Tier prices are buyer totals. */
@Serializable data class PublicTicketEvent(
    val code: String, val title: String, val description: String? = null, val orgName: String, val venueName: String, val venueAddress: String? = null,
    val startsAt: String, val doorsAt: String? = null, val status: String, val maxPerOrder: Int, val onSale: Boolean,
    val imageUrl: String? = null, val imageWidth: Int? = null, val imageHeight: Int? = null,
    val tiers: List<TicketTier>, val sections: List<PublicTicketSection>, val admissionLeft: Int? = null,
)

@Serializable data class TicketOrderItem(
    val id: String, val kind: String = "admission", val label: String, val sectionName: String, val row: String? = null, val seat: String? = null,
    val tierName: String, val priceCents: Int,
    /** What the ticket's QR code holds, once paid. */
    val qr: String? = null, val appleWalletUrl: String? = null, val googleWalletUrl: String? = null, val checkedInAt: String? = null,
)
/** A buyer's order; amounts are what the buyer pays. */
@Serializable data class TicketOrder(
    val id: String, val code: String, val status: String, val eventTitle: String, val orgName: String, val venueName: String,
    val venueAddress: String? = null, val startsAt: String, val buyerName: String, val buyerEmail: String, val totalCents: Int,
    val holdUntil: String, val items: List<TicketOrderItem>, val pdfUrl: String? = null,
)
@Serializable data class PlacedOrder(val orderId: String, val token: String, val url: String, val status: String)
@Serializable data class TicketableMatch(val id: String, val title: String, val detail: String, val startsAt: String)

// ---------- Scanning ----------

@Serializable data class ScanEvent(val id: String, val orgName: String, val title: String, val startsAt: String, val venueName: String, val status: String, val sold: Int, val checkedIn: Int, val parkingSold: Int = 0, val parkingIn: Int = 0)
@Serializable data class ScanTicket(val id: String, val short: String, val label: String, val tierName: String, val holder: String, val accessible: Boolean = false, val kind: String = "admission")
/** What the gate shows after a scan. message says why, in the scanner's language. */
@Serializable data class ScanResult(
    /** admitted, already_used, wrong_event, void, event_cancelled or not_found. */
    val result: String, val ok: Boolean, val message: String, val ticket: ScanTicket? = null,
    val checkedInAt: String? = null, val checkedInBy: String? = null, val gate: String? = null, val mode: String = "entry", val sold: Int, val checkedIn: Int,
)
@Serializable data class ScanLogEntry(val id: String, val kind: String? = null, val result: String, val label: String? = null, val holder: String? = null, val gate: String? = null, val by: String? = null, val at: String)
@Serializable data class ScanLog(val sold: Int, val checkedIn: Int, val scans: List<ScanLogEntry>)
