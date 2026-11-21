package app.teamledger.android.data

/** Every sport TeamLedger knows by name; the same list as web/src/lib/sports.ts. */
data class Sport(val id: String, val label: String, val emoji: String, val game: String, val solo: Boolean) {
    companion object {
        val all = listOf(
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
        private val byId = all.associateBy { it.id }

        /** The catalogue entry, or a generic one for a sport typed by hand. */
        fun of(id: String): Sport = byId[id]
            ?: Sport(id, id.replaceFirstChar(Char::uppercase).replace('-', ' ').ifBlank { "Sport" }, "🏅", "Game", false)
    }
}

/** Discover filters. */
val LEVELS = listOf("rec" to "Rec", "club" to "Club", "school" to "School", "adult" to "Adult")
val LEVEL_HINTS = mapOf(
    "rec" to "Community league: everyone plays, no tryouts",
    "club" to "Competitive or travel, usually with tryouts",
    "school" to "A school or after-school team",
    "adult" to "Grown-ups league",
)
val GENDERS = listOf("coed" to "Coed", "girls" to "Girls", "boys" to "Boys")
