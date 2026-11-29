package com.siliwafer.somossports.nfc

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.cardemulation.CardEmulation
import android.nfc.cardemulation.HostApduService
import android.nfc.tech.IsoDep
import android.nfc.tech.Ndef
import android.os.Bundle

/**
 * Tickets over NFC: the same signed code as the QR code, delivered by a tap.
 *
 *  - A buyer's Android phone shows a ticket and turns on "Tap to enter": until they leave
 *    that screen, [TicketHceService] answers a SELECT of [AID] with the ticket's code
 *    (Host Card Emulation, phone unlocked only).
 *  - A wristband or card can carry the code in an NDEF text or URI record.
 *  - The scanner reads either ([readTicket]) and posts the text to the same scan endpoint
 *    as the camera, so the server's rules (used once, right event, refunds…) don't change.
 *  - iPhones read the same AID and records with Core NFC (ScanViews.swift).
 */
object TicketNfc {
    /** Proprietary AID: F0 + "SOMOS1". Also listed in the iOS Info.plist. */
    const val AID_HEX = "F0534F4D4F5331"
    val AID: ByteArray = hex(AID_HEX)
    val OK = byteArrayOf(0x90.toByte(), 0x00)
    private val NOT_FOUND = byteArrayOf(0x6A, 0x82.toByte())

    /** The ticket code this phone hands to a scanner, while its ticket is on screen. */
    @Volatile var armed: String? = null

    fun hasHce(ctx: Context) = ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION) && NfcAdapter.getDefaultAdapter(ctx) != null
    fun adapter(ctx: Context): NfcAdapter? = NfcAdapter.getDefaultAdapter(ctx)

    fun selectApdu(): ByteArray = byteArrayOf(0x00, 0xA4.toByte(), 0x04, 0x00, AID.size.toByte()) + AID + byteArrayOf(0x00)

    /** The card's answer to a command: the armed code for our SELECT, else "not found". */
    fun respond(apdu: ByteArray): ByteArray {
        val code = armed
        return if (code != null && isSelectOfAid(apdu)) code.toByteArray(Charsets.UTF_8) + OK else NOT_FOUND
    }

    private fun isSelectOfAid(apdu: ByteArray): Boolean =
        apdu.size >= 5 + AID.size && apdu[1] == 0xA4.toByte() && apdu[2] == 0x04.toByte() && apdu[4].toInt() == AID.size && apdu.copyOfRange(5, 5 + AID.size).contentEquals(AID)

    /** While this activity is in front, prefer our service for the ticket AID (in case another app claims it). */
    fun preferWhileShown(activity: Activity, on: Boolean) {
        val a = adapter(activity) ?: return
        runCatching {
            val ce = CardEmulation.getInstance(a)
            if (on) ce.setPreferredService(activity, ComponentName(activity, TicketHceService::class.java)) else ce.unsetPreferredService(activity)
        }
    }

    /** What a tapped tag or phone carries: a ticket phone's code, or the text of the tag's first readable record. Runs off the main thread. */
    fun readTicket(tag: Tag): String? {
        IsoDep.get(tag)?.let { iso ->
            runCatching {
                iso.connect()
                iso.timeout = 2000
                val res = iso.transceive(selectApdu())
                iso.close()
                if (res.size > 2 && res.copyOfRange(res.size - 2, res.size).contentEquals(OK)) return String(res, 0, res.size - 2, Charsets.UTF_8)
            }
            runCatching { iso.close() }
        }
        val ndef = Ndef.get(tag) ?: return null
        val message = ndef.cachedNdefMessage ?: runCatching { ndef.connect(); ndef.ndefMessage.also { ndef.close() } }.getOrNull() ?: return null
        return textOf(message)
    }

    fun textOf(message: NdefMessage): String? = message.records.firstNotNullOfOrNull { r ->
        when {
            r.tnf == NdefRecord.TNF_WELL_KNOWN && r.type.contentEquals(NdefRecord.RTD_TEXT) -> {
                // Status byte: bit 7 = UTF-16, low 6 bits = language code length.
                val p = r.payload
                if (p.isEmpty()) null else {
                    val lang = p[0].toInt() and 0x3F
                    String(p, 1 + lang, p.size - 1 - lang, if (p[0].toInt() and 0x80 != 0) Charsets.UTF_16 else Charsets.UTF_8)
                }
            }
            r.toUri() != null -> r.toUri().toString()
            r.tnf == NdefRecord.TNF_MIME_MEDIA && String(r.type, Charsets.US_ASCII).startsWith("text/") -> String(r.payload, Charsets.UTF_8)
            else -> null
        }
    }?.trim()?.takeIf { it.isNotEmpty() }

    /** Reader mode for the gate: every tap calls [onRead] (on a binder thread) with what was read. */
    fun startReading(activity: Activity, onRead: (String?) -> Unit): Boolean {
        val a = adapter(activity) ?: return false
        if (!a.isEnabled) return false
        val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V
        // Ask the same tag again after a pause so one tap isn't read twice.
        a.enableReaderMode(activity, { tag -> onRead(runCatching { readTicket(tag) }.getOrNull()) }, flags, Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 1000) })
        return true
    }

    fun stopReading(activity: Activity) { runCatching { adapter(activity)?.disableReaderMode(activity) } }

    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
}

/** The buyer's phone as a ticket: answers the gate's SELECT with the code of the ticket on screen. */
class TicketHceService : HostApduService() {
    override fun processCommandApdu(commandApdu: ByteArray, extras: Bundle?): ByteArray = TicketNfc.respond(commandApdu)
    override fun onDeactivated(reason: Int) {}
}
