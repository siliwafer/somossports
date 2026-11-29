package com.siliwafer.somossports.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.siliwafer.somossports.data.Api
import com.siliwafer.somossports.data.LocalCache
import com.siliwafer.somossports.data.ApiException
import com.siliwafer.somossports.data.AuthResponse
import com.siliwafer.somossports.data.Channel
import com.siliwafer.somossports.data.ClubRef
import com.siliwafer.somossports.data.Household
import com.siliwafer.somossports.data.MeResponse
import com.siliwafer.somossports.data.NotificationsResponse
import com.siliwafer.somossports.data.SessionStore
import com.siliwafer.somossports.data.TeamSummary
import com.siliwafer.somossports.data.User
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.push.Push
import com.siliwafer.somossports.sync.InstantSync
import kotlinx.coroutines.launch

/** Signed-in state shared by every screen. */
class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val session = SessionStore(app)
    val instantSync = InstantSync(app)

    var ready by mutableStateOf(false); private set
    var server by mutableStateOf(""); private set
    private var token by mutableStateOf<String?>(null)
    var user by mutableStateOf<User?>(null); private set
    var clubs by mutableStateOf<List<ClubRef>>(emptyList()); private set
    var household by mutableStateOf<Household?>(null); private set
    var teams by mutableStateOf<List<TeamSummary>>(emptyList()); private set
    var unreadNotifications by mutableIntStateOf(0)
    var unreadChat by mutableIntStateOf(0)
    /** RSVPs, payments, forms and requests waiting on you (from Today). */
    var needs by mutableStateOf<List<com.siliwafer.somossports.data.NeedsAnswer>>(emptyList())
    suspend fun refreshNeeds() {
        val start = java.time.LocalDate.now().atStartOfDay(java.time.ZoneId.systemDefault()).toInstant()
        runCatching { api.get<com.siliwafer.somossports.data.TodayResponse>("/today?from=$start&to=${start.plusSeconds(86400)}") }.onSuccess { needs = it.needs }
    }
    /** A screen to open, from a tapped notification: "event/ID" or "chat/ID". */
    var pendingRoute by mutableStateOf<String?>(null)
    /** Parent, player, coach, ref, organizer; the setup checklist; organizations for organizer mode. */
    var roles by mutableStateOf<com.siliwafer.somossports.data.MyRoles?>(null)
    private val prefs = app.getSharedPreferences("somossports", android.content.Context.MODE_PRIVATE)
    /** Organizer mode: Today and Schedule show this organization instead of your own day. Empty for your own view. */
    var orgMode by mutableStateOf(prefs.getString("orgMode", "") ?: "")
        private set
    fun chooseOrgMode(id: String) { orgMode = id; prefs.edit().putString("orgMode", id).apply() }
    suspend fun refreshRoles() {
        runCatching { api.get<com.siliwafer.somossports.data.MyRoles>("/me/roles") }.getOrNull()?.let { r ->
            roles = r
            user?.let { u -> LocalCache.saveAccount(com.siliwafer.somossports.data.AccountSnapshot(u, clubs, household, teams, r)) }
            if (orgMode.isNotEmpty() && r.orgs.none { it.id == orgMode }) chooseOrgMode("")
        }
    }

    val api get() = Api(server, token)
    val signedIn get() = token != null && user != null

    init {
        viewModelScope.launch {
            server = session.server()
            token = session.token()
            // Open signed in from the last saved snapshot, so the app works without a connection.
            LocalCache.init(getApplication())
            if (token != null) LocalCache.account()?.let { s ->
                clubs = s.clubs; household = s.household; teams = s.teams; roles = s.roles; user = s.user
            }
            if (token != null) {
                try { refreshMe() } catch (e: ApiException) { if (e.status == 401) signOutLocally() } catch (_: Exception) { }
            }
            ready = true
            // Phone-calendar sync can take a while; do it after the UI is up.
            if (token != null) syncCalendar()
        }
    }

    suspend fun login(email: String, password: String) {
        val res: AuthResponse = Api(server, null).send("POST", "/auth/login", body("email" to email.trim(), "password" to password))
        finishAuth(res)
    }

    suspend fun signup(name: String, email: String, password: String, householdName: String, inviteCode: String) {
        val res: AuthResponse = Api(server, null).send(
            "POST", "/auth/signup",
            body("name" to name, "email" to email.trim(), "password" to password, "householdName" to householdName, "inviteCode" to inviteCode),
        )
        finishAuth(res)
        // A team's family code: carry on to picking which kids join (once they're added).
        val code = inviteCode.trim().uppercase()
        if (code.isNotEmpty() && runCatching { api.get<kotlinx.serialization.json.JsonObject>("/invites/$code")["kind"]?.toString()?.trim('"') }.getOrNull() == "team_family") pendingRoute = "join/$code"
    }

    private suspend fun finishAuth(res: AuthResponse) {
        token = res.token
        session.saveToken(res.token)
        // refreshMe sets `user` last: setting it swaps the login screen out and cancels its scope.
        refreshMe()
    }

    /** Bumped when the language changes, so the whole UI redraws in it. */
    var languageVersion by mutableStateOf(0); private set

    /** Pick the app's language (null follows the device). Saved to the account too, so notifications follow it. */
    fun setLanguage(code: String?) {
        L10n.chosen = code
        languageVersion++
        viewModelScope.launch { runCatching { api.call("PUT", "/me/locale", com.siliwafer.somossports.data.body("locale" to code)) } }
    }

    suspend fun refreshMe() {
        // Fetch everything first, then publish. Setting `user` can recompose away the caller
        // (e.g. the login screen), cancelling this coroutine, so it goes last.
        val me: MeResponse = api.get("/me")
        val h = if (me.user.householdId != null) api.get<Household>("/household") else null
        val t = api.get<List<TeamSummary>>("/teams")
        if (LocalCache.userId != me.user.id) LocalCache.setUser(me.user.id)
        LocalCache.saveAccount(com.siliwafer.somossports.data.AccountSnapshot(me.user, me.clubs, h, t, roles))
        clubs = me.clubs
        household = h
        teams = t
        // A language chosen on the web (or another device) applies here too.
        me.user.locale?.let { l -> if (l in listOf("en", "es", "zh") && L10n.chosen != l) { L10n.chosen = l; languageVersion++ } }
        user = me.user
        AppIcons.apply(getApplication(), me.user.appIcon)
        viewModelScope.launch { refreshRoles() }
        viewModelScope.launch { refreshBadges() }
        viewModelScope.launch { registerPush() }
    }

    /**
     * Tells the server where to push. Runs after every sign-in and launch: the server ties the
     * registration to this session, so signing out (here or by a password reset) ends it.
     */
    suspend fun registerPush() {
        if (token == null) return
        val pushToken = Push.token(getApplication()) ?: return
        runCatching { api.call("POST", "/devices", body("token" to pushToken, "platform" to "android")) }
    }

    /** On returning to the app: refresh, and go to sign-in if the session ended elsewhere. */
    fun checkSession() = viewModelScope.launch {
        if (token == null) return@launch
        try { refreshMe() } catch (e: ApiException) { if (e.status == 401) signOutLocally() } catch (_: Exception) { }
    }

    suspend fun refreshBadges() {
        runCatching { api.get<NotificationsResponse>("/notifications") }.onSuccess { unreadNotifications = it.unread }
        if (user?.canMessage == true) {
            runCatching { api.get<List<Channel>>("/channels") }.onSuccess { list -> unreadChat = list.sumOf { it.unread }; LocalCache.saveChannels(list) }
        }
    }

    suspend fun syncCalendar() {
        if (token != null) instantSync.sync(api)
    }

    suspend fun updatePreferences(vararg pairs: Pair<String, Any?>) {
        val me: MeResponse = api.send("PATCH", "/me", body(*pairs))
        user = me.user
        AppIcons.apply(getApplication(), me.user.appIcon)
    }

    suspend fun setServer(url: String) {
        server = url.trim().trimEnd('/')
        session.saveServer(server)
    }

    /** A page on the web app, e.g. the password reset or privacy policy. */
    fun webUrl(path: String) = server.trimEnd('/') + "/" + path

    /** A media or API path from the server ("/media/…", "/api/v1/…") as a full URL. */
    fun absolute(path: String) = if (path.startsWith("http")) path else server.trimEnd('/') + path

    /** Save a clip to Downloads with the system download manager (it carries the session). */
    fun downloadClip(context: android.content.Context, clip: com.siliwafer.somossports.data.Clip): Boolean {
        val path = clip.downloadUrl ?: return false
        val req = android.app.DownloadManager.Request(android.net.Uri.parse(absolute(path)))
            .setTitle(clip.title ?: tr("Somos Sports clip"))
            .setMimeType("video/mp4")
            .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, "${(clip.title ?: "clip").replace(Regex("[^\\w -]"), "")}-${clip.id}.mp4")
        token?.let { req.addRequestHeader("authorization", "Bearer $it") }
        (context.getSystemService(android.content.Context.DOWNLOAD_SERVICE) as android.app.DownloadManager).enqueue(req)
        return true
    }

    /** Save a PDF from the API (a roster sheet) to Downloads; the notification opens it. */
    fun downloadPdf(context: android.content.Context, path: String, filename: String) {
        val req = android.app.DownloadManager.Request(android.net.Uri.parse(server.trimEnd('/') + "/api/v1" + path))
            .setTitle(filename)
            .setMimeType("application/pdf")
            .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, filename)
        token?.let { req.addRequestHeader("authorization", "Bearer $it") }
        (context.getSystemService(android.content.Context.DOWNLOAD_SERVICE) as android.app.DownloadManager).enqueue(req)
    }

    suspend fun resendVerification() { api.call("POST", "/auth/verification") }

    /** Signs out every other device; this one stays signed in. */
    suspend fun changePassword(current: String, new: String) {
        api.call("POST", "/me/password", body("current" to current, "password" to new))
    }

    /** Permanently deletes the account (Google Play requires in-app deletion). */
    suspend fun deleteAccount(password: String) {
        api.call("POST", "/me/delete", body("password" to password))
        signOutLocally()
    }

    fun signOut() = viewModelScope.launch {
        runCatching { api.call("POST", "/auth/logout") }
        signOutLocally()
    }

    private suspend fun signOutLocally() {
        com.siliwafer.somossports.push.LeaveAlarm.cancelAll(getApplication())
        token = null
        user = null
        household = null
        teams = emptyList()
        roles = null
        chooseOrgMode("")
        session.saveToken(null)
        instantSync.disable()
        LocalCache.clear()
    }

    /** Save a chat document to Downloads with the system download manager. */
    fun downloadAttachment(context: android.content.Context, a: com.siliwafer.somossports.data.Attachment) {
        val req = android.app.DownloadManager.Request(android.net.Uri.parse(absolute(a.url)))
            .setTitle(a.name)
            .setMimeType(a.type)
            .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, a.name)
        (context.getSystemService(android.content.Context.DOWNLOAD_SERVICE) as android.app.DownloadManager).enqueue(req)
    }
}
