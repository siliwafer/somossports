package app.teamledger.android.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import app.teamledger.android.BuildConfig
import kotlinx.coroutines.flow.first

private val Context.store by preferencesDataStore("session")

/**
 * Persists the server address and session token.
 * TODO before release: move the token to an EncryptedFile / Keystore-backed store.
 */
class SessionStore(private val context: Context) {
    private val tokenKey = stringPreferencesKey("token")
    private val serverKey = stringPreferencesKey("server")

    suspend fun token(): String? = context.store.data.first()[tokenKey]
    suspend fun server(): String = context.store.data.first()[serverKey] ?: BuildConfig.DEFAULT_SERVER_URL

    suspend fun saveToken(token: String?) = context.store.edit { if (token == null) it.remove(tokenKey) else it[tokenKey] = token }
    suspend fun saveServer(url: String) = context.store.edit { it[serverKey] = url }
}
