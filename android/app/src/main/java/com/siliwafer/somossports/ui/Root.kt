package com.siliwafer.somossports.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.navigationBarsPadding
import com.siliwafer.somossports.ui.components.MidnightTabBar
import com.siliwafer.somossports.ui.components.TabBarItem
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.background
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.siliwafer.somossports.push.Push
import com.siliwafer.somossports.ui.screens.CalendarSyncScreen
import com.siliwafer.somossports.ui.screens.ScheduleSearchScreen
import com.siliwafer.somossports.ui.screens.ChatInfoScreen
import com.siliwafer.somossports.ui.screens.SubbingScreen
import com.siliwafer.somossports.ui.screens.PlayerProfileScreen
import com.siliwafer.somossports.ui.screens.TripEditorScreen
import com.siliwafer.somossports.ui.screens.ChatListScreen
import com.siliwafer.somossports.ui.screens.ConversationScreen
import com.siliwafer.somossports.ui.screens.EventDetailScreen
import com.siliwafer.somossports.ui.screens.EventFormScreen
import com.siliwafer.somossports.ui.screens.FamilyScreen
import com.siliwafer.somossports.ui.screens.JoinScreen
import com.siliwafer.somossports.ui.screens.LoginScreen
import com.siliwafer.somossports.ui.screens.NotificationsScreen
import com.siliwafer.somossports.ui.screens.ScheduleScreen
import com.siliwafer.somossports.ui.screens.SettingsScreen
import com.siliwafer.somossports.ui.screens.TeamDetailScreen
import com.siliwafer.somossports.ui.screens.DiscoverScreen
import com.siliwafer.somossports.ui.screens.DiscoverTeamScreen
import com.siliwafer.somossports.ui.screens.MeScreen
import com.siliwafer.somossports.ui.screens.ProfileScreen
import com.siliwafer.somossports.ui.screens.OrgDetailScreen
import com.siliwafer.somossports.ui.screens.OrgsScreen
import com.siliwafer.somossports.ui.screens.RefsScreen
import com.siliwafer.somossports.ui.screens.GameVideoScreen
import com.siliwafer.somossports.ui.screens.TodayScreen
import com.siliwafer.somossports.ui.screens.WelcomeScreen
import com.siliwafer.somossports.ui.screens.PaymentsScreen
import com.siliwafer.somossports.ui.screens.ReportsScreen
import com.siliwafer.somossports.ui.screens.FormFillScreen
import com.siliwafer.somossports.ui.screens.OrgScheduleScreen


@Composable
fun SomosSportsRoot(initialInvite: String?) {
    SomosSportsTheme {
        val vm: AppViewModel = viewModel()
        // A new language redraws everything.
        androidx.compose.runtime.key(vm.languageVersion) { when {
            !vm.ready -> Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            !vm.signedIn -> LoginScreen(vm)
            // New accounts first say what brought them here.
            vm.roles?.onboarded == false -> WelcomeScreen(vm) { r -> if (r != null) vm.roles = r }
            else -> MainNav(vm, initialInvite)
        } }
    }
}

@Composable
private fun MainNav(vm: AppViewModel, initialInvite: String?) {
    val nav = rememberNavController()
    val entry by nav.currentBackStackEntryAsState()
    val current = entry?.destination?.route
    val context = LocalContext.current

    // Ask once for notification permission (Android 13+), then register for push.
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(Unit) {
        if (Push.available(context) && !Push.canNotify(context)) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
    // Coming back to the app: refresh, or show sign-in if the session ended elsewhere.
    LifecycleResumeEffect(Unit) {
        vm.checkSession()
        onPauseOrDispose { }
    }
    // A tapped notification opens its event or conversation.
    LaunchedEffect(vm.pendingRoute) {
        val route = vm.pendingRoute ?: return@LaunchedEffect
        vm.pendingRoute = null
        if (route.startsWith("chat/") && vm.user?.canMessage != true) return@LaunchedEffect
        nav.navigate(route) { launchSingleTop = true }
    }
    val tabs = buildList {
        add(TabBarItem("today", tr("Today"), "today"))
        add(TabBarItem("schedule", tr("Schedule"), "schedule"))
        if (vm.user?.canMessage == true) add(TabBarItem("chat", tr("Chat"), "chat", vm.unreadChat))
        // Teams, family, calendar sync and settings live under Me.
        add(TabBarItem("me", tr("Me"), "me", vm.unreadNotifications))
    }

    Scaffold(
        containerColor = Tl.bg,
        bottomBar = {
            if (tabs.any { it.route == current }) {
                MidnightTabBar(tabs, current, onSelect = { route ->
                    nav.navigate(route) {
                        popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                        launchSingleTop = true
                        restoreState = true
                    }
                }, modifier = Modifier.navigationBarsPadding())
            }
        },
    ) { padding ->
        NavHost(nav, startDestination = if (initialInvite != null) "join/$initialInvite" else "today", modifier = Modifier.padding(padding)) {
            composable("today") {
                TodayScreen(vm, onEvent = { nav.navigate("event/$it") }, onVideo = { nav.navigate("video/$it") }, onRefs = { nav.navigate("refs") },
                    onSubs = { nav.navigate("discover") }, onMe = { nav.navigate("me") { launchSingleTop = true } },
                    onForm = { id, p -> nav.navigate("form/$id?player=${p ?: ""}") }, onPayments = { nav.navigate("payments") },
                    onOrg = { nav.navigate("org/$it") }, onChat = { nav.navigate(if (it == "reports") "reports" else "chat/$it") }, onRoute = { nav.navigate(it) })
            }
            composable("video/{id}") { ScheduleBack(nav) { back -> GameVideoScreen(vm, it.arguments!!.getString("id")!!, back) } }
            composable("refs") { ScheduleBack(nav) { back -> RefsScreen(vm, back) } }
            composable("orgs") { ScheduleBack(nav) { back -> OrgsScreen(vm, onOrg = { id -> nav.navigate("org/$id") }, onBack = back) } }
            composable("org/{id}") { ScheduleBack(nav) { back -> OrgDetailScreen(vm, it.arguments!!.getString("id")!!, back, onVenue = { v -> nav.navigate("venue/$v") }, onTicketEvent = { t -> nav.navigate("ticket-event/$t") }, onForm = { f -> nav.navigate("form/$f?player=") }, onNewLeagueForm = { l, k -> nav.navigate("form-new?team=&league=$l&kind=$k") }) } }
            composable("tickets") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.TicketsScreen(vm, back, onBuy = { c -> nav.navigate("buy/$c") }) } }
            composable("buy/{code}") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.BuyTicketsScreen(vm, it.arguments!!.getString("code")!!, back) } }
            composable("ticket-event/{id}") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.TicketEventStaffScreen(vm, it.arguments!!.getString("id")!!, back, onScan = { e, t -> nav.navigate("scan/$e?title=${android.net.Uri.encode(t)}") }, onSupplies = { e -> nav.navigate("ticket-event/$e/supplies") }) } }
            composable("ticket-event/{id}/supplies") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.SupplyRequestScreen(vm, it.arguments!!.getString("id")!!, back) } }
            composable("scan-events") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.ScanEventsScreen(vm, back) { e -> nav.navigate("scan/${e.id}?title=${android.net.Uri.encode(e.title)}") } } }
            composable("scan/{id}?title={title}") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.ScanTicketsScreen(vm, it.arguments!!.getString("id")!!, it.arguments?.getString("title") ?: "", back) } }
            composable("venue/{id}") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.VenueDetailScreen(vm, it.arguments!!.getString("id")!!, back) } }
            composable("profile/{id}") { ScheduleBack(nav) { back -> ProfileScreen(vm, it.arguments!!.getString("id")!!, back) } }
            composable("imports") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.ImportsScreen(vm, back, onOpen = { id -> nav.navigate("import/$id") }) } }
            composable("import/{id}") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.ImportDetailScreen(vm, it.arguments!!.getString("id")!!, back, onFamilies = { t -> nav.navigate("families/$t") }) } }
            composable("families/{team}") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.FamiliesScreen(vm, it.arguments!!.getString("team")!!, back) } }
            composable("link/{code}") { ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.FamilyLinkScreen(vm, it.arguments!!.getString("code")!!, back, onTeam = { t -> nav.navigate("team/$t") { popUpTo("link/{code}") { inclusive = true } } }) } }
            composable("subbing") { ScheduleBack(nav) { back -> SubbingScreen(vm, back) } }
            composable("payments") { ScheduleBack(nav) { back -> PaymentsScreen(vm, back) } }
            composable("reports") { ScheduleBack(nav) { back -> ReportsScreen(vm, back) } }
            composable("welcome") { ScheduleBack(nav) { back -> WelcomeScreen(vm) { r -> if (r != null) vm.roles = r; back() } } }
            composable("form/{id}?player={player}") { ScheduleBack(nav) { back -> FormFillScreen(vm, it.arguments!!.getString("id")!!, it.arguments?.getString("player")?.ifEmpty { null }, back, onEdit = { id -> nav.navigate("form-edit/$id") }) } }
            // Write a form (new for a team or league, starting from the kind's built-in text) or change one nobody has signed yet.
            composable("form-new?team={team}&league={league}&kind={kind}") {
                ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.FormEditorScreen(vm, null, it.arguments?.getString("team")?.ifEmpty { null }, it.arguments?.getString("league")?.ifEmpty { null }, it.arguments?.getString("kind")?.ifEmpty { null } ?: "custom", back,
                    onSaved = { id -> nav.navigate("form/$id?player=") { popUpTo("form-new?team={team}&league={league}&kind={kind}") { inclusive = true } } }) }
            }
            composable("form-edit/{id}") {
                ScheduleBack(nav) { back -> com.siliwafer.somossports.ui.screens.FormEditorScreen(vm, it.arguments!!.getString("id")!!, null, null, "custom", back,
                    onSaved = { id -> nav.navigate("form/$id?player=") { popUpTo("form/{id}?player={player}") { inclusive = true } } }) }
            }
            composable("schedule") { if (vm.orgMode.isNotEmpty()) OrgScheduleScreen(vm, vm.orgMode) else ScheduleScreen(vm, onOpen = { nav.navigate("event/$it") }, onNew = { nav.navigate("event-new") }, onNotifications = { nav.navigate("notifications") }, onSearch = { nav.navigate("schedule-search") }) }
            composable("schedule-search") { ScheduleBack(nav) { back -> ScheduleSearchScreen(vm, back, onOpen = { nav.navigate("event/$it") }) } }
            composable("event/{id}") {
                val eid = it.arguments!!.getString("id")!!
                ScheduleBack(nav) { back -> EventDetailScreen(vm, eid, back, onEdit = { id -> nav.navigate("event-edit/$id") }, onVideo = { id -> nav.navigate("video/$id") },
                    onTrip = { team, trip -> nav.navigate("trip-edit/$team?trip=${trip.orEmpty()}&event=$eid") }) }
            }
            composable("trip-edit/{team}?trip={trip}&event={event}") {
                ScheduleBack(nav) { back -> TripEditorScreen(vm, it.arguments!!.getString("team")!!, it.arguments?.getString("trip")?.ifEmpty { null }, it.arguments?.getString("event")?.ifEmpty { null }, back) }
            }
            composable("player-profile/{id}") { ScheduleBack(nav) { back -> PlayerProfileScreen(vm, it.arguments!!.getString("id")!!, back) } }
            composable("event-new") { ScheduleBack(nav) { back -> EventFormScreen(vm, null, back) } }
            composable("event-new/{team}") { ScheduleBack(nav) { back -> EventFormScreen(vm, null, back, presetTeam = it.arguments!!.getString("team")) } }
            composable("event-edit/{id}") { ScheduleBack(nav) { back -> EventFormScreen(vm, it.arguments!!.getString("id"), back) } }
            composable("chat") { ChatListScreen(vm, onOpen = { id -> nav.navigate("chat/$id") }, onReports = { nav.navigate("reports") }) }
            composable("chat/{id}") {
                val id = it.arguments!!.getString("id")!!
                ScheduleBack(nav) { back -> ConversationScreen(vm, id, back, onInfo = { title -> nav.navigate("chat-info/$id?title=${android.net.Uri.encode(title)}") }, onRoute = { r -> nav.navigate(r) }) }
            }
            composable("chat-info/{id}?title={title}") {
                ScheduleBack(nav) { back -> ChatInfoScreen(vm, it.arguments!!.getString("id")!!, it.arguments?.getString("title").orEmpty(), back, onRoute = { r -> nav.navigate(r) }) }
            }
            composable("discover") { ScheduleBack(nav) { back -> DiscoverScreen(vm, back, onOpen = { id -> nav.navigate("discover/$id") }) } }
            composable("discover/{id}") { ScheduleBack(nav) { back -> DiscoverTeamScreen(vm, it.arguments!!.getString("id")!!, back) } }
            composable("me") {
                MeScreen(
                    vm,
                    onTeam = { id -> nav.navigate("team/$id") },
                    onJoin = { code -> nav.navigate("join/$code") },
                    onDiscover = { nav.navigate("discover") },
                    onFamily = { nav.navigate("family") },
                    onCalendar = { nav.navigate("calendar") },
                    onSettings = { nav.navigate("settings") },
                    onRefs = { nav.navigate("refs") },
                    onOrgs = { nav.navigate("orgs") },
                    onHighlights = { vm.user?.id?.let { id -> nav.navigate("profile/$id") } },
                    onNotifications = { nav.navigate("notifications") },
                    onPayments = { nav.navigate("payments") },
                    onTickets = { nav.navigate("tickets") },
                    onScan = { nav.navigate("scan-events") },
                    onPlayerProfile = { id -> nav.navigate("player-profile/$id") },
                    onRoles = { nav.navigate("welcome") },
                    onSubbing = { nav.navigate("subbing") },
                    onRoute = { r -> nav.navigate(r) },
                    onImports = { nav.navigate("imports") },
                )
            }
            composable("team/{id}") { ScheduleBack(nav) { back -> TeamDetailScreen(vm, it.arguments!!.getString("id")!!, back, onEvent = { id -> nav.navigate("event/$id") }, onForm = { id -> nav.navigate("form/$id?player=") }, onTrip = { trip -> nav.navigate("trip-edit/${it.arguments!!.getString("id")!!}?trip=${trip.orEmpty()}&event=") }, onFamilies = { t -> nav.navigate("families/$t") }, onAddEvent = { t -> nav.navigate("event-new/$t") }, onNewForm = { k -> nav.navigate("form-new?team=${it.arguments!!.getString("id")!!}&league=&kind=$k") }) } }
            composable("join/{code}") { ScheduleBack(nav) { back -> JoinScreen(vm, it.arguments!!.getString("code")!!, back) } }
            composable("family") { ScheduleBack(nav) { back -> FamilyScreen(vm, back, onProfile = { id -> nav.navigate("player-profile/$id") }) } }
            composable("settings") { ScheduleBack(nav) { back -> SettingsScreen(vm, back) } }
            composable("calendar") { ScheduleBack(nav) { back -> CalendarSyncScreen(vm, back) } }
            composable("notifications") { ScheduleBack(nav) { back -> NotificationsScreen(vm, back, onRoute = { r -> nav.navigate(r) }) } }
        }
    }
}

/** Gives a pushed screen a back action that falls back to the schedule when there's nothing to pop. */
@Composable
private fun ScheduleBack(nav: androidx.navigation.NavHostController, content: @Composable (back: () -> Unit) -> Unit) {
    content { if (!nav.popBackStack()) nav.navigate("schedule") }
}
