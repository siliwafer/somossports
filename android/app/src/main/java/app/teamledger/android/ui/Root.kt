package app.teamledger.android.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Settings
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
import app.teamledger.android.push.Push
import app.teamledger.android.ui.screens.CalendarSyncScreen
import app.teamledger.android.ui.screens.ChatListScreen
import app.teamledger.android.ui.screens.ConversationScreen
import app.teamledger.android.ui.screens.EventDetailScreen
import app.teamledger.android.ui.screens.EventFormScreen
import app.teamledger.android.ui.screens.FamilyScreen
import app.teamledger.android.ui.screens.JoinScreen
import app.teamledger.android.ui.screens.LoginScreen
import app.teamledger.android.ui.screens.NotificationsScreen
import app.teamledger.android.ui.screens.ScheduleScreen
import app.teamledger.android.ui.screens.SettingsScreen
import app.teamledger.android.ui.screens.TeamDetailScreen
import app.teamledger.android.ui.screens.TeamsScreen

private data class TabItem(val route: String, val label: String, val icon: ImageVector)

@Composable
fun TeamLedgerRoot(initialInvite: String?) {
    TeamLedgerTheme {
        val vm: AppViewModel = viewModel()
        when {
            !vm.ready -> Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            !vm.signedIn -> LoginScreen(vm)
            else -> MainNav(vm, initialInvite)
        }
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
        add(TabItem("schedule", "Schedule", Icons.Filled.DateRange))
        if (vm.user?.canMessage == true) add(TabItem("chat", "Chat", Icons.Filled.Email))
        add(TabItem("teams", "Teams", Icons.Filled.Person))
        if (vm.user?.householdId != null) add(TabItem("family", "Family", Icons.Filled.Home))
        add(TabItem("settings", "Settings", Icons.Filled.Settings))
    }

    Scaffold(
        bottomBar = {
            if (tabs.any { it.route == current }) {
                NavigationBar {
                    tabs.forEach { tab ->
                        NavigationBarItem(
                            selected = current == tab.route,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = {
                                val badge = when (tab.route) { "chat" -> vm.unreadChat; "settings" -> vm.unreadNotifications; else -> 0 }
                                BadgedBox(badge = { if (badge > 0) Badge { Text("$badge") } }) { Icon(tab.icon, null) }
                            },
                            label = { Text(tab.label) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        NavHost(nav, startDestination = if (initialInvite != null) "join/$initialInvite" else "schedule", modifier = Modifier.padding(padding)) {
            composable("schedule") { ScheduleScreen(vm, onOpen = { nav.navigate("event/$it") }, onNew = { nav.navigate("event-new") }, onNotifications = { nav.navigate("notifications") }) }
            composable("event/{id}") { ScheduleBack(nav) { back -> EventDetailScreen(vm, it.arguments!!.getString("id")!!, back, onEdit = { id -> nav.navigate("event-edit/$id") }) } }
            composable("event-new") { ScheduleBack(nav) { back -> EventFormScreen(vm, null, back) } }
            composable("event-edit/{id}") { ScheduleBack(nav) { back -> EventFormScreen(vm, it.arguments!!.getString("id"), back) } }
            composable("chat") { ChatListScreen(vm, onOpen = { id -> nav.navigate("chat/$id") }) }
            composable("chat/{id}") { ScheduleBack(nav) { back -> ConversationScreen(vm, it.arguments!!.getString("id")!!, back) } }
            composable("teams") { TeamsScreen(vm, onOpen = { id -> nav.navigate("team/$id") }, onJoin = { code -> nav.navigate("join/$code") }) }
            composable("team/{id}") { ScheduleBack(nav) { back -> TeamDetailScreen(vm, it.arguments!!.getString("id")!!, back, onEvent = { id -> nav.navigate("event/$id") }) } }
            composable("join/{code}") { ScheduleBack(nav) { back -> JoinScreen(vm, it.arguments!!.getString("code")!!, back) } }
            composable("family") { FamilyScreen(vm) }
            composable("settings") { SettingsScreen(vm, onCalendar = { nav.navigate("calendar") }, onNotifications = { nav.navigate("notifications") }) }
            composable("calendar") { ScheduleBack(nav) { back -> CalendarSyncScreen(vm, back) } }
            composable("notifications") { ScheduleBack(nav) { back -> NotificationsScreen(vm, back, onEvent = { id -> nav.navigate("event/$id") }) } }
        }
    }
}

/** Gives a pushed screen a back action that falls back to the schedule when there's nothing to pop. */
@Composable
private fun ScheduleBack(nav: androidx.navigation.NavHostController, content: @Composable (back: () -> Unit) -> Unit) {
    content { if (!nav.popBackStack()) nav.navigate("schedule") }
}
