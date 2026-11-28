package com.siliwafer.somossports.data

import android.content.Context
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import java.io.File

/**
 * What the app keeps on the phone so it opens instantly and works offline: who you are, your teams,
 * the chat list and the latest messages in each conversation, and chat photos and documents.
 * Kept per account in the cache folder, and wiped on sign-out.
 */
object LocalCache {
    private lateinit var root: File
    private lateinit var prefs: android.content.SharedPreferences
    var userId: String? = null
        private set

    fun init(context: Context) {
        if (::root.isInitialized) return
        root = File(context.cacheDir, "somossports")
        prefs = context.getSharedPreferences("somossports", Context.MODE_PRIVATE)
        userId = prefs.getString("cacheUser", null)
    }

    private fun safe(name: String) = name.replace(Regex("[^\\w.-]"), "_")

    private fun dir(sub: String): File? {
        val u = userId ?: return null
        return File(File(root, safe(u)), sub).apply { mkdirs() }
    }

    fun <T> read(sub: String, name: String, serializer: KSerializer<T>): T? =
        runCatching { File(dir(sub) ?: return null, safe(name) + ".json").readText().let { Api.json.decodeFromString(serializer, it) } }.getOrNull()

    fun <T> write(sub: String, name: String, serializer: KSerializer<T>, value: T) {
        val d = dir(sub) ?: return
        runCatching {
            val tmp = File(d, safe(name) + ".tmp")
            tmp.writeText(Api.json.encodeToString(serializer, value))
            tmp.renameTo(File(d, safe(name) + ".json"))
        }
    }

    // Chat
    fun messages(channelId: String): List<Message> = read("chat", channelId, ListSerializer(Message.serializer())).orEmpty()
    /** Keeps the latest 150 messages of a conversation. */
    fun saveMessages(channelId: String, list: List<Message>) = write("chat", channelId, ListSerializer(Message.serializer()), list.takeLast(150))
    fun channels(): List<Channel>? = read("chat", "channels", ListSerializer(Channel.serializer()))
    fun saveChannels(list: List<Channel>) = write("chat", "channels", ListSerializer(Channel.serializer()), list)

    /** A chat photo or document, by attachment id (the URL's signature changes; the file doesn't). */
    fun file(attachmentId: String): ByteArray? = runCatching { File(dir("files") ?: return null, safe(attachmentId)).readBytes() }.getOrNull()
    fun saveFile(attachmentId: String, bytes: ByteArray) { runCatching { File(dir("files") ?: return, safe(attachmentId)).writeBytes(bytes) } }

    // Account
    fun account(): AccountSnapshot? = read("account", "me", AccountSnapshot.serializer())
    fun saveAccount(s: AccountSnapshot) = write("account", "me", AccountSnapshot.serializer(), s)

    fun setUser(id: String?) {
        userId = id
        prefs.edit().putString("cacheUser", id).apply()
    }

    /** Everything for this account, on sign-out. */
    fun clear() {
        userId?.let { File(root, safe(it)).deleteRecursively() }
        setUser(null)
    }
}
