package com.siliwafer.somossports.data

import java.math.BigDecimal
import java.math.RoundingMode

/**
 * Cents from an amount someone typed: "$1,200", "1,200.50", "19,99" or "1.234,56".
 * Grouping separators are dropped and the result is rounded to the nearest cent; null if it isn't a non-negative amount.
 */
fun moneyCents(typed: String): Int? {
    var s = typed.replace("$", "").replace(" ", "").trim()
    if (s.isEmpty()) return null
    val comma = s.lastIndexOf(','); val dot = s.lastIndexOf('.')
    s = when {
        // The later of the two is the decimal point.
        comma >= 0 && dot >= 0 -> if (comma > dot) s.replace(".", "").replace(',', '.') else s.replace(",", "")
        // "1,200" or "12,000,000" groups thousands; "19,99" is a decimal comma.
        comma >= 0 -> if (Regex("""^\d{1,3}(,\d{3})+$""").matches(s)) s.replace(",", "") else s.replace(',', '.')
        else -> s
    }
    val d = s.toBigDecimalOrNull() ?: return null
    if (d < BigDecimal.ZERO) return null
    return d.movePointRight(2).setScale(0, RoundingMode.HALF_UP).toInt()
}
