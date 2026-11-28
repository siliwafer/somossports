package com.siliwafer.somossports.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.ui.L10n
import com.siliwafer.somossports.ui.Tl
import com.siliwafer.somossports.ui.heavy
import com.siliwafer.somossports.ui.instant
import com.siliwafer.somossports.ui.kicker
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

// Building blocks for the "Midnight Sport" look, shared by the tab screens.

/** A blue kicker ("WED · NOV 25") over a big italic title ("TODAY"), with square buttons to the right. */
@Composable
fun PageHeader(title: String, kicker: String? = null, modifier: Modifier = Modifier, trailing: @Composable RowScope.() -> Unit = {}) {
    Row(modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 20.dp, bottom = 4.dp), verticalAlignment = Alignment.Bottom) {
        Column(Modifier.weight(1f)) {
            if (!kicker.isNullOrEmpty()) Text(kicker.uppercase(), style = kicker(15), color = Tl.accentText)
            Text(title.uppercase(), style = heavy(46), color = Tl.text, maxLines = 1, modifier = Modifier.semantics { heading() })
        }
        Row(Modifier.padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), content = trailing)
    }
}

/** The square 44dp button in a page header: card-coloured, or solid blue for the main action. */
@Composable
fun HeaderButton(icon: String, label: String, badge: Int = 0, filled: Boolean = false, onClick: () -> Unit) {
    Box {
        Box(
            Modifier.size(44.dp).clip(RoundedCornerShape(12.dp))
                .background(if (filled) Tl.accent else Tl.card)
                .then(if (filled) Modifier else Modifier.border(1.dp, Tl.line, RoundedCornerShape(12.dp)))
                .clickable(onClickLabel = label, role = Role.Button, onClick = onClick)
                .semantics { contentDescription = if (badge > 0) "$label $badge" else label },
            contentAlignment = Alignment.Center,
        ) { LineIcon(icon, null, size = 22.dp, tint = if (filled) Color.White else Tl.text) }
        if (badge > 0) CountBadge(badge, Modifier.align(Alignment.TopEnd).offset(x = 8.dp, y = (-8).dp))
    }
}

/** A round blue count: unread messages, what needs you. */
@Composable
fun CountBadge(n: Int, modifier: Modifier = Modifier, ring: Color? = null) {
    Box(
        modifier.then(if (ring != null) Modifier.border(2.dp, ring, CircleShape) else Modifier)
            .defaultMinSize(minWidth = 22.dp, minHeight = 22.dp)
            .background(Tl.accent, RoundedCornerShape(50)).padding(horizontal = 6.dp),
        contentAlignment = Alignment.Center,
    ) { Text("$n", style = kicker(13).copy(letterSpacing = androidx.compose.ui.unit.TextUnit.Unspecified), color = Color.White, maxLines = 1) }
}

/** A slanted box, like a kit stripe. */
class SlantShape(private val slant: Dp = 4.dp) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val s = with(density) { slant.toPx() }
        return Outline.Generic(Path().apply {
            moveTo(s, 0f); lineTo(size.width, 0f); lineTo(size.width - s, size.height); lineTo(0f, size.height); close()
        })
    }
}

/** "NEXT UP", "SOFIA · PRACTICE", a kid on a team: condensed caps on a slanted tint of the colour. */
@Composable
fun SlantTag(text: String, color: Color = Tl.accent, solid: Boolean = false, plain: Boolean = false) {
    Text(
        text.uppercase(), style = kicker(13), maxLines = 1,
        color = when { solid -> Color.White; plain -> Tl.muted; else -> color },
        modifier = (if (plain) Modifier else Modifier.background(if (solid) Tl.accent else color.copy(alpha = 0.2f), SlantShape()))
            .padding(horizontal = if (plain) 2.dp else 9.dp, vertical = 2.dp),
    )
}

/** A kid's colour as a small slanted swatch. */
@Composable
fun Swatch(color: Color) = Box(Modifier.size(width = 10.dp, height = 7.dp).background(color, SlantShape(2.dp)))

/** Diagonal kit stripes fading in from the right of a feature card. */
fun Modifier.kitStripes(color: Color): Modifier = drawBehind {
    val band = 16.dp.toPx(); val gap = 18.dp.toPx(); val rise = size.height * 0.45f
    val path = Path()
    var x = size.width * 0.45f - rise
    while (x < size.width) {
        path.moveTo(x, size.height); path.lineTo(x + rise, 0f); path.lineTo(x + rise + band, 0f); path.lineTo(x + band, size.height); path.close()
        x += band + gap
    }
    clipRect {
        drawPath(path, Brush.horizontalGradient(0.42f to color.copy(alpha = 0f), 0.75f to color, startX = 0f, endX = size.width))
    }
}

/** "5:30" over "PM" on a dark tile, scoreboard-style. */
@Composable
fun TimeTile(iso: String, width: Dp = 74.dp, height: Dp = 64.dp, size: Int = 31) {
    val (clock, period) = clockParts(iso)
    Column(
        Modifier.size(width, height).background(Tl.tile, RoundedCornerShape(12.dp)).semantics(mergeDescendants = true) {},
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Text(clock, style = heavy(size), color = Color.White, maxLines = 1)
        if (period.isNotEmpty()) Text(period.uppercase(), style = kicker(11), color = Color.White.copy(alpha = 0.85f))
    }
}

/** The time apart from its AM/PM, in the app's language. */
fun clockParts(iso: String): Pair<String, String> {
    val t = instant(iso).atZone(ZoneId.systemDefault())
    val full = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(L10n.locale).format(t)
    val period = DateTimeFormatter.ofPattern("a", L10n.locale).format(t)
    return if (period.isNotBlank() && full.contains(period)) full.replace(period, "").trim() to period else full to ""
}

/** "LATER TODAY", "YOUR TEAMS 3": tracked caps with the count in blue. */
@Composable
fun SectionCaps(text: String, count: Int? = null, modifier: Modifier = Modifier) {
    Row(modifier.semantics(mergeDescendants = true) { heading() }, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(text.uppercase(), style = kicker(15), color = Tl.label)
        if (count != null && count > 0) Text("$count", style = kicker(15), color = Tl.accentText)
    }
}

/** The card surface: rounded, filled, with a hairline edge. */
@Composable
fun Modifier.card(radius: Dp = 16.dp): Modifier =
    clip(RoundedCornerShape(radius)).background(Tl.card).border(1.dp, Tl.line, RoundedCornerShape(radius))

/** Rows in one rounded card; put [CardDivider] between them. */
@Composable
fun CardStack(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) =
    Column(modifier.fillMaxWidth().card(), content = content)

@Composable
fun CardDivider() = HorizontalDivider(thickness = 1.dp, color = Tl.line)

/** A row in a menu card: icon, title, detail or count, chevron. */
@Composable
fun MenuRow(icon: String, title: String, detail: String? = null, badge: Int = 0, tint: Color = Tl.muted, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 15.dp), verticalAlignment = Alignment.CenterVertically) {
        LineIcon(icon, null, size = 21.dp, tint = tint)
        Text(title, style = androidx.compose.material3.MaterialTheme.typography.bodyLarge, color = Tl.text, modifier = Modifier.weight(1f).padding(start = 14.dp))
        if (detail != null) Text(detail, style = androidx.compose.material3.MaterialTheme.typography.bodyMedium, color = Tl.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp).weight(1f, fill = false))
        if (badge > 0) CountBadge(badge, Modifier.padding(start = 8.dp))
        Chevron(Modifier.padding(start = 8.dp))
    }
}

@Composable
fun Chevron(modifier: Modifier = Modifier) = LineIcon("chevron", null, modifier, size = 18.dp, tint = Tl.muted.copy(alpha = 0.8f))

/** A square icon tile inside a card row. */
@Composable
fun IconTile(icon: String, tint: Color = Tl.accentText, size: Dp = 44.dp) =
    Box(Modifier.size(size).background(Tl.raised, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
        LineIcon(icon, null, size = size * 0.5f, tint = tint)
    }

/** A kid filter chip: condensed caps on a rounded block, inverted when chosen. */
@Composable
fun KidChip(name: String, color: Color?, on: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.clip(RoundedCornerShape(10.dp)).background(if (on) Tl.inverse else Tl.card)
            .then(if (on) Modifier else Modifier.border(1.dp, Tl.line, RoundedCornerShape(10.dp)))
            .clickable(role = Role.Tab, onClick = onClick).semantics { selected = on }
            .padding(horizontal = 14.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (color != null) Swatch(color)
        Text(name.uppercase(), style = kicker(17).copy(letterSpacing = androidx.compose.ui.unit.TextUnit(1f, androidx.compose.ui.unit.TextUnitType.Sp)), color = if (on) Tl.onInverse else Tl.text)
    }
}

enum class BlockKind { Primary, Secondary, Outline }

/** Condensed caps on a rounded block: solid blue, quiet grey, or a blue outline. */
@Composable
fun BlockButton(text: String, modifier: Modifier = Modifier, kind: BlockKind = BlockKind.Primary, color: Color? = null, icon: String? = null, enabled: Boolean = true, onClick: () -> Unit) {
    val fg = color ?: when (kind) { BlockKind.Primary -> Color.White; BlockKind.Outline -> Tl.accentText; BlockKind.Secondary -> Tl.text }
    val shape = RoundedCornerShape(if (kind == BlockKind.Outline) 10.dp else 12.dp)
    Row(
        modifier.clip(shape)
            .background(when (kind) { BlockKind.Primary -> Tl.accent; BlockKind.Secondary -> Tl.raised; BlockKind.Outline -> Color.Transparent })
            .then(if (kind == BlockKind.Outline) Modifier.border(BorderStroke(1.5.dp, color ?: Tl.accent), shape) else Modifier)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = if (kind == BlockKind.Outline) 12.dp else 14.dp, vertical = if (kind == BlockKind.Outline) 9.dp else 14.dp),
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) { LineIcon(icon, null, size = 18.dp, tint = if (kind == BlockKind.Secondary && color == null) Tl.accentText else fg); Spacer(Modifier.width(8.dp)) }
        Text(text.uppercase(), style = kicker(if (kind == BlockKind.Outline) 16 else 18).copy(letterSpacing = androidx.compose.ui.unit.TextUnit(1.1f, androidx.compose.ui.unit.TextUnitType.Sp)), color = fg.copy(alpha = if (enabled) 1f else 0.5f), maxLines = 1)
    }
}

/** Two-way switch: TEAM ROOMS / PRIVATE. */
@Composable
fun Segments(options: List<Triple<String, Int, Boolean>>, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().card(14.dp).padding(4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        options.forEachIndexed { i, (label, badge, on) ->
            Row(
                Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(if (on) Tl.inverse else Color.Transparent)
                    .clickable(role = Role.Tab) { onSelect(i) }.semantics { selected = on }.padding(vertical = 11.dp),
                horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(label.uppercase(), style = kicker(17).copy(letterSpacing = androidx.compose.ui.unit.TextUnit(1.4f, androidx.compose.ui.unit.TextUnitType.Sp)), color = if (on) Tl.onInverse else Tl.muted)
                if (badge > 0 && !on) CountBadge(badge, Modifier.padding(start = 6.dp))
            }
        }
    }
}

data class TabBarItem(val route: String, val label: String, val icon: String, val badge: Int = 0)

/** The floating scoreboard at the bottom: the chosen tab lifts out as a tile. */
@Composable
fun MidnightTabBar(items: List<TabBarItem>, current: String?, onSelect: (String) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.padding(horizontal = 14.dp).padding(bottom = 8.dp).fillMaxWidth()
            .shadow(16.dp, RoundedCornerShape(22.dp), ambientColor = Color.Black.copy(alpha = 0.3f), spotColor = Color.Black.copy(alpha = 0.3f))
            .clip(RoundedCornerShape(22.dp)).background(Tl.tabBar).border(1.dp, Color.White.copy(alpha = 0.06f), RoundedCornerShape(22.dp))
            .padding(6.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        items.forEach { item ->
            val on = item.route == current
            Column(
                Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(if (on) Tl.tabOn else Color.Transparent)
                    .clickable(role = Role.Tab) { onSelect(item.route) }
                    .semantics(mergeDescendants = true) { selected = on; contentDescription = if (item.badge > 0) "${item.label} ${item.badge}" else item.label }
                    .padding(vertical = 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                val tint = if (on) Tl.tabOnText else Color(0xFF8B93A5)
                Box {
                    LineIcon(item.icon, null, size = 22.dp, tint = tint)
                    if (item.badge > 0) CountBadge(item.badge, Modifier.align(Alignment.TopEnd).offset(x = 15.dp, y = (-9).dp), ring = Tl.tabBar)
                }
                Text(item.label.uppercase(), style = kicker(12), color = tint, maxLines = 1)
            }
        }
    }
}

/** Padding for a screen's scrolling content under the floating tab bar. */
val ScreenPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp)

@Composable
fun VSpace(h: Dp) = Spacer(Modifier.height(h))
