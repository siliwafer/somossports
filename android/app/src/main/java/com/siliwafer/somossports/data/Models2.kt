package com.siliwafer.somossports.data

import com.siliwafer.somossports.ui.tr

import kotlinx.serialization.Serializable

// Roles and organizer mode, payments, live scores, forms, public league pages,
// drive times and safer chat. Same shapes as the web app's src/lib/types.ts.

// ---------- Roles ----------

@Serializable data class OrgRef(val id: String, val name: String)
@Serializable data class SetupStep(val id: String, val role: String, val title: String, val detail: String, val href: String, val done: Boolean)
@Serializable data class MyRoles(
    val picked: List<String>, val roles: List<String>, val onboarded: Boolean, val orgs: List<OrgRef>,
    val selfPlayerId: String? = null, val homeAddress: String? = null, val setup: List<SetupStep>,
)
@Serializable data class NeedsAnswer(
    val kind: String, val id: String, val title: String, val detail: String, val playerId: String? = null, val playerName: String? = null,
    val color: String? = null, val eventId: String? = null, val startsAt: String? = null, val amountCents: Int? = null, val href: String,
)
@Serializable data class KidRef(val id: String, val firstName: String, val color: String)
@Serializable data class SubAvailability(
    val available: Boolean, val playerId: String? = null, val sports: List<String> = emptyList(),
    val positions: String? = null, val city: String? = null, val maxMiles: Int? = null,
)
@Serializable data class AvailableSub(val userId: String, val name: String, val playerId: String, val age: Int, val sports: List<String>, val positions: String? = null, val city: String? = null)
@Serializable data class FreeAgent(
    val id: String, val divisionId: String, val divisionName: String, val leagueName: String, val orgName: String, val playerId: String,
    val playerName: String, val age: Int, val positions: String? = null, val note: String? = null, val status: String,
    val teamId: String? = null, val teamName: String? = null, val mine: Boolean,
)

// ---------- Organizer mode ----------

@Serializable data class OrgSide(val teamId: String, val name: String, val color: String)
@Serializable data class OrgRefName(val name: String, val status: String)
@Serializable data class OrgLive(val home: Int, val away: Int, val period: String? = null)
@Serializable data class OrgGame(
    val matchId: String, val divisionId: String, val divisionName: String, val leagueName: String, val sport: String, val round: Int,
    val startsAt: String? = null, val endsAt: String? = null, val locationName: String? = null, val address: String? = null,
    val home: OrgSide? = null, val away: OrgSide? = null, val homeScore: Int? = null, val awayScore: Int? = null, val status: String,
    val refs: List<OrgRefName> = emptyList(), val live: OrgLive? = null,
) { val label get() = tr("{0} vs. {1}", home?.name ?: tr("TBD"), away?.name ?: tr("TBD")) }
@Serializable data class OrgInfo(val id: String, val name: String, val slug: String? = null, val public: Boolean)
@Serializable data class OrgRegistration(val divisionId: String, val divisionName: String, val leagueName: String, val teamId: String, val teamName: String)
@Serializable data class Unpaid(val count: Int, val cents: Int)
@Serializable data class OrgToday(
    val org: OrgInfo, val games: List<OrgGame>, val scoresToEnter: List<OrgGame>, val needRefs: List<OrgGame>,
    val registrations: List<OrgRegistration>, val freeAgents: List<FreeAgent>, val unpaid: Unpaid, val channelId: String? = null,
)
@Serializable data class OrgSchedule(val locations: List<String>, val games: List<OrgGame>)

// ---------- Payments ----------

@Serializable data class PaymentLine(
    val id: String, val chargeId: String, val kind: String, val title: String, val payer: String, val householdId: String? = null,
    val teamId: String? = null, val playerName: String? = null, val amountCents: Int, val status: String, val method: String? = null,
    val paidAt: String? = null, val dueAt: String? = null, val from: String, val canPay: Boolean,
)
@Serializable data class ChargeTotals(val dueCents: Int, val paidCents: Int, val lines: Int, val paidLines: Int)
@Serializable data class Charge(
    val id: String, val kind: String, val title: String, val note: String? = null, val amountCents: Int, val dueAt: String? = null,
    val teamId: String? = null, val teamName: String? = null, val totals: ChargeTotals, val lines: List<PaymentLine>, val canManage: Boolean,
)
@Serializable data class MyPayments(val provider: String? = null, val due: List<PaymentLine>, val paid: List<PaymentLine>)
@Serializable data class CheckoutUrl(val url: String)

fun money(cents: Int): String = if (cents % 100 == 0) "$${cents / 100}" else "$%.2f".format(cents / 100.0)

// ---------- Live score and stats ----------

@Serializable data class StatKind(val id: String, val label: String, val points: Int)
@Serializable data class LiveScore(
    val eventId: String, val us: Int, val them: Int, val period: String? = null, val status: String, val teamName: String, val opponent: String? = null,
) { val isLive get() = status == "live" }
@Serializable data class StatEntry(
    val id: String, val playerId: String? = null, val playerName: String? = null, val side: String, val stat: String, val points: Int,
    val period: String? = null, val createdAt: String,
)
@Serializable data class SheetPlayer(val id: String, val firstName: String, val lastName: String, val jersey: String? = null)
@Serializable data class Person(val id: String, val name: String)
@Serializable data class GameSheet(
    val eventId: String, val sport: String, val score: LiveScore? = null, val canKeep: Boolean, val scorekeeper: Person? = null,
    val kinds: List<StatKind>, val periods: List<String>, val players: List<SheetPlayer>, val stats: List<StatEntry>,
    val recap: String? = null, val helpers: List<Person> = emptyList(),
)
@Serializable data class WLT(val w: Int, val l: Int, val t: Int)
@Serializable data class StatRow(val playerId: String, val name: String, val jersey: String? = null, val games: Int, val points: Int, val totals: Map<String, Int>)
@Serializable data class TeamStats(val teamId: String, val record: WLT, val kinds: List<StatKind>, val players: List<StatRow>)
@Serializable data class StandingRow(val teamId: String, val teamName: String, val played: Int, val w: Int, val l: Int, val t: Int, val pf: Int, val pa: Int, val diff: Int, val pts: Int)

// ---------- Forms ----------

/** type: text | longtext | yesno | date | checkbox (a ticked checkbox answers "yes"). */
@Serializable data class FormField(val id: String, val label: String, val type: String, val required: Boolean)
/** One of your players' signed copies of a form; sealed is false for signatures from before sealed records. */
@Serializable data class FormSigned(val responseId: String, val playerId: String, val playerName: String, val signedAt: String, val sealed: Boolean = false)
@Serializable data class TLForm(
    val id: String, val kind: String, val title: String, val body: String? = null, val fields: List<FormField>, val teamId: String? = null,
    val leagueId: String? = null, val from: String, val done: Int, val total: Int, val canManage: Boolean,
    /** Goes up with each edit; editable while nobody has signed it yet. */
    val version: Int = 1, val editable: Boolean = false,
    /** On GET /forms/:id, what this family has signed (their copies). */
    val signed: List<FormSigned>? = null,
)
/** What the form fills in by itself for this player (FormDoc AUTO_FIELDS). */
@Serializable data class FormAuto(val player: String, val birthdate: String? = null, val team: String)
@Serializable data class FormTodo(val form: TLForm, val playerId: String, val playerName: String, val auto: FormAuto? = null)
@Serializable data class FormResponse(
    val id: String, val playerName: String, val answers: Map<String, String>, val signedName: String, val signedBy: String? = null, val signedAt: String,
    val sealed: Boolean = false, val timestampedAt: String? = null,
)
/** POST /forms/:id/responses answers with the form plus the new signature's id. */
@Serializable data class FormSignResult(val responseId: String)
/** GET /forms/templates/:kind: the starting text for the editor. */
@Serializable data class FormTemplate(val kind: String, val title: String, val body: String = "", val fields: List<FormField> = emptyList())
@Serializable data class FormStatusRow(val playerId: String, val name: String, val response: FormResponse? = null)
@Serializable data class FormStatus(val form: TLForm, val players: List<FormStatusRow>)

// ---------- Drive times and chat safety ----------

@Serializable data class DriveTime(val eventId: String, val minutes: Int, val km: Double, val leaveAt: String, val arriveBy: String, val source: String, val from: String)
@Serializable data class MessageReport(
    val id: String, val messageId: String, val channelId: String, val channelName: String, val body: String, val senderName: String? = null,
    val reporterName: String, val reason: String, val createdAt: String,
)

/** "45 min", "3 h", "12 h 30 min". */
fun durationText(minutes: Int): String =
    if (minutes < 60) tr("{0} min", minutes) else if (minutes % 60 == 0) tr("{0} h", minutes / 60) else tr("{0} h {1} min", minutes / 60, minutes % 60)

/** Longer than this by car, "leave by" stops being useful: it's a trip. */
const val LONG_DRIVE_MINUTES = 6 * 60

/** "Leave by 5:10 PM · 25 min with traffic", or just the drive for a long one. */
fun DriveTime.summary(): String {
    val drive = tr(if (source == "traffic") "{0} with traffic" else "{0} drive", durationText(minutes)) + if (from == "home") tr(" from home") else ""
    if (minutes > LONG_DRIVE_MINUTES) return drive
    val leave = if (!java.time.Instant.parse(leaveAt).isAfter(java.time.Instant.now())) tr("Leave now") else tr("Leave by {0}", com.siliwafer.somossports.ui.timeOf(leaveAt))
    return "$leave · $drive"
}
