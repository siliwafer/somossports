package com.siliwafer.somossports.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.siliwafer.somossports.BuildConfig
import kotlinx.coroutines.flow.first
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private val Context.store by preferencesDataStore("session")

/**
 * Persists the server address and the session token. The token is encrypted
 * with an AES-GCM key that lives in the Android Keystore and never leaves it,
 * so a copied DataStore file is useless on another device.
 */
class SessionStore(private val context: Context) {
    private val tokenKey = stringPreferencesKey("token_enc")
    private val legacyTokenKey = stringPreferencesKey("token")
    private val serverKey = stringPreferencesKey("server")

    suspend fun token(): String? {
        val prefs = context.store.data.first()
        prefs[tokenKey]?.let { return runCatching { TokenCipher.decrypt(it) }.getOrNull() }
        // Migrate a token saved in plain text by an earlier build.
        val legacy = prefs[legacyTokenKey] ?: return null
        saveToken(legacy)
        return legacy
    }

    suspend fun server(): String = context.store.data.first()[serverKey] ?: if (isEmulator) BuildConfig.DEFAULT_SERVER_URL else BuildConfig.DEVICE_SERVER_URL

    /** The emulator talks to the dev machine at 10.0.2.2; a real phone uses the hosted development server. */
    private val isEmulator get() = android.os.Build.HARDWARE in setOf("ranchu", "goldfish") || android.os.Build.FINGERPRINT.startsWith("generic")

    suspend fun saveToken(token: String?) = context.store.edit {
        it.remove(legacyTokenKey)
        if (token == null) it.remove(tokenKey) else it[tokenKey] = TokenCipher.encrypt(token)
    }

    suspend fun saveServer(url: String) = context.store.edit { it[serverKey] = url }
}

private object TokenCipher {
    private const val ALIAS = "somossports.session"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key()) }
        val sealed = cipher.iv + cipher.doFinal(plain.toByteArray())
        return Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    fun decrypt(encoded: String): String {
        val bytes = Base64.decode(encoded, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
        return String(cipher.doFinal(bytes, 12, bytes.size - 12))
    }
}
