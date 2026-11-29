package com.siliwafer.somossports.data

/**
 * A form's document: plain text with fields placed right in the sentences, so a signed copy
 * reads "I, Ana Rivera, parent of Mia Rivera…" instead of blanks. Same rules as the web's
 * formdoc.ts (and iOS FormDoc.swift):
 *
 * Stored body: paragraphs separated by a blank line, "# " for a heading, "- " for a bullet, and
 * {{id}} where a field's answer goes. The id is one of the form's fields or an automatic one
 * (player, birthdate, team, signer, date). Fields that don't appear in the text are asked after it.
 *
 * In the editor the same text reads [[Field label]]; toEditor / fromEditor convert between the two.
 */
object FormDoc {
    data class Auto(val id: String, val label: String)

    /** English labels; they're i18n keys (pass tr to translate). */
    val AUTO_FIELDS = listOf(
        Auto("player", "Player name"),
        Auto("birthdate", "Player birthdate"),
        Auto("team", "Team"),
        Auto("signer", "Signer name"),
        Auto("date", "Date signed"),
    )

    fun isAuto(id: String) = AUTO_FIELDS.any { it.id == id }

    sealed interface Part
    data class TextPart(val text: String) : Part
    data class FieldPart(val field: String) : Part

    /** kind: "h", "p" or "li". */
    data class Block(val kind: String, val parts: List<Part>)

    private val TOKEN = Regex("""\{\{([\w-]{1,40})\}\}""")
    private val BULLET = Regex("""^[-•*] """)
    private val EDITOR_TOKEN = Regex("""\[\[([^\[\]\n]{1,120})\]\]""")

    private fun parts(line: String, known: (String) -> Boolean): List<Part> {
        val out = mutableListOf<Part>()
        var last = 0
        for (m in TOKEN.findAll(line)) {
            val id = m.groupValues[1]
            if (!known(id)) continue
            if (m.range.first > last) out += TextPart(line.substring(last, m.range.first))
            out += FieldPart(id)
            last = m.range.last + 1
        }
        if (last < line.length) out += TextPart(line.substring(last))
        return out
    }

    /** The body as headings, paragraphs and bullets. Unknown {{tokens}} stay as text. */
    fun parse(body: String?, fieldIds: Collection<String>): List<Block> {
        if (body.isNullOrEmpty()) return emptyList()
        val ids = fieldIds.toSet()
        val known = { id: String -> id in ids || isAuto(id) }
        val blocks = mutableListOf<Block>()
        val para = mutableListOf<String>()
        fun flush() {
            if (para.isNotEmpty()) blocks += Block("p", parts(para.joinToString(" "), known))
            para.clear()
        }
        for (raw in body.replace(Regex("\r\n?"), "\n").split("\n")) {
            val line = raw.trim()
            when {
                line.isEmpty() -> flush()
                line.startsWith("# ") -> { flush(); blocks += Block("h", parts(line.substring(2).trim(), known)) }
                BULLET.containsMatchIn(line) -> { flush(); blocks += Block("li", parts(line.substring(2).trim(), known)) }
                else -> para += line
            }
        }
        flush()
        return blocks
    }

    fun parseDoc(body: String?, fields: List<FormField>) = parse(body, fields.map { it.id })

    /** Field ids placed in the text, in order. */
    fun placedIds(body: String?, fields: List<FormField>): List<String> {
        val seen = mutableListOf<String>()
        for (b in parseDoc(body, fields)) for (p in b.parts) if (p is FieldPart && p.field !in seen) seen += p.field
        return seen
    }

    /** Fields asked after the text: the ones it doesn't place. */
    fun questions(body: String?, fields: List<FormField>): List<FormField> {
        val placed = placedIds(body, fields).toSet()
        return fields.filter { it.id !in placed }
    }

    /** How an answer reads in the text. */
    fun answerText(field: FormField?, value: String?, tr: (String) -> String = { it }): String {
        if (value.isNullOrEmpty()) return ""
        return when (field?.type) {
            "yesno" -> when (value) { "yes" -> tr("Yes"); "no" -> tr("No"); else -> value }
            "checkbox" -> if (value == "yes") tr("Agreed") else tr("Not agreed")
            else -> value
        }
    }

    /** Stored body → editor text. `label` gives an automatic field's label in the editor's language. */
    fun toEditor(body: String?, fields: List<FormField>, label: (String) -> String = { it }): String {
        if (body.isNullOrEmpty()) return ""
        return TOKEN.replace(body) { m ->
            val id = m.groupValues[1]
            val auto = AUTO_FIELDS.firstOrNull { it.id == id }
            if (auto != null) "[[${label(auto.label)}]]"
            else fields.firstOrNull { it.id == id }?.let { "[[${it.label}]]" } ?: m.value
        }
    }

    private fun norm(s: String) = s.trim().lowercase().replace(Regex("\\s+"), " ")

    data class Stored(val body: String, val fields: List<FormField>)

    /**
     * Editor text → stored body, matching [[labels]] to fields (or automatic ones). A [[label]]
     * that matches nothing adds a required text field with that label.
     */
    fun fromEditor(text: String, fields: List<FormField>, label: (String) -> String = { it }): Stored {
        val out = fields.toMutableList()
        fun nextId(): String {
            var n = out.size + 1
            while (out.any { it.id == "q$n" }) n++
            return "q$n"
        }
        val body = EDITOR_TOKEN.replace(text) { m ->
            val raw = m.groupValues[1]
            val want = norm(raw)
            val auto = AUTO_FIELDS.firstOrNull { norm(it.label) == want || norm(label(it.label)) == want }
            if (auto != null) return@replace "{{${auto.id}}}"
            var f = out.firstOrNull { norm(it.label) == want }
            if (f == null) {
                f = FormField(nextId(), raw.trim(), "text", true)
                out += f
            }
            "{{${f.id}}}"
        }
        return Stored(body, out)
    }
}
