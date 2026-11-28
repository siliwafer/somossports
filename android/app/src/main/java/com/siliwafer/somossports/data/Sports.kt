package com.siliwafer.somossports.data

import com.siliwafer.somossports.ui.tr

/** Every sport Somos Sports knows by name; the same list as web/src/lib/sports.ts. */
data class Sport(val id: String, val label: String, val emoji: String, val game: String, val solo: Boolean) {
    companion object {
        private val raw = listOf(
        Sport("soccer", "Soccer", "⚽", "Game", false),
        Sport("basketball", "Basketball", "🏀", "Game", false),
        Sport("baseball", "Baseball", "⚾", "Game", false),
        Sport("softball", "Softball", "🥎", "Game", false),
        Sport("volleyball", "Volleyball", "🏐", "Match", false),
        Sport("football", "Football", "🏈", "Game", false),
        Sport("flag-football", "Flag football", "🏈", "Game", false),
        Sport("hockey", "Ice hockey", "🏒", "Game", false),
        Sport("field-hockey", "Field hockey", "🏑", "Game", false),
        Sport("lacrosse", "Lacrosse", "🥍", "Game", false),
        Sport("rugby", "Rugby", "🏉", "Match", false),
        Sport("cricket", "Cricket", "🏏", "Match", false),
        Sport("water-polo", "Water polo", "🤽", "Game", false),
        Sport("ultimate", "Ultimate", "🥏", "Game", false),
        Sport("handball", "Handball", "🤾", "Match", false),
        Sport("futsal", "Futsal", "⚽", "Game", false),
        Sport("swimming", "Swimming", "🏊", "Meet", true),
        Sport("diving", "Diving", "🤿", "Meet", true),
        Sport("track", "Track & field", "🏃", "Meet", true),
        Sport("cross-country", "Cross country", "🏃", "Meet", true),
        Sport("tennis", "Tennis", "🎾", "Match", true),
        Sport("pickleball", "Pickleball", "🏓", "Match", true),
        Sport("table-tennis", "Table tennis", "🏓", "Match", true),
        Sport("badminton", "Badminton", "🏸", "Match", true),
        Sport("golf", "Golf", "⛳", "Tournament", true),
        Sport("gymnastics", "Gymnastics", "🤸", "Meet", true),
        Sport("cheer", "Cheer", "📣", "Competition", false),
        Sport("dance", "Dance", "💃", "Competition", false),
        Sport("wrestling", "Wrestling", "🤼", "Meet", true),
        Sport("martial-arts", "Martial arts", "🥋", "Tournament", true),
        Sport("fencing", "Fencing", "🤺", "Tournament", true),
        Sport("rowing", "Rowing", "🚣", "Regatta", false),
        Sport("cycling", "Cycling", "🚴", "Race", true),
        Sport("skiing", "Skiing", "⛷️", "Race", true),
        Sport("figure-skating", "Figure skating", "⛸️", "Competition", true),
        Sport("climbing", "Climbing", "🧗", "Competition", true),
        Sport("equestrian", "Equestrian", "🏇", "Show", true),
        Sport("bowling", "Bowling", "🎳", "Match", false),
        Sport("esports", "Esports", "🎮", "Match", false),
        )
        /** In the app's current language. */
        val all: List<Sport> get() = raw.map { it.copy(label = tr(it.label), game = tr(it.game)) }
        private val byId = raw.associateBy { it.id }

        /** The catalogue entry, or a generic one for a sport typed by hand. */
        fun of(id: String): Sport = byId[id]?.let { it.copy(label = tr(it.label), game = tr(it.game)) }
            ?: Sport(id, tr(id.replaceFirstChar(Char::uppercase).replace('-', ' ')).ifBlank { tr("Sport") }, "🏅", tr("Game"), false)
    }
}

/** Discover filters. */
val LEVELS get() = listOf("rec" to tr("Rec"), "club" to tr("Club"), "school" to tr("School"), "adult" to tr("Adult"))
val LEVEL_HINTS get() = mapOf(
    "rec" to tr("Community league: everyone plays, no tryouts"),
    "club" to tr("Competitive or travel, usually with tryouts"),
    "school" to tr("A school or after-school team"),
    "adult" to tr("Adult league"),
)
val GENDERS get() = listOf("coed" to tr("Coed"), "girls" to tr("Girls"), "boys" to tr("Boys"))
