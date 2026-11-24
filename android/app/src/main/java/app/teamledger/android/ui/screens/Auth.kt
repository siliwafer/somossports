@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package app.teamledger.android.ui.screens

import app.teamledger.android.ui.tr

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.sp
import app.teamledger.android.R
import app.teamledger.android.ui.Cone
import app.teamledger.android.ui.Display
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalUriHandler
import app.teamledger.android.BuildConfig
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.components.ErrorText
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(vm: AppViewModel) {
    val uriHandler = LocalUriHandler.current
    var signup by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var household by remember { mutableStateOf("") }
    var invite by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var editServer by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    fun submit() = scope.launch {
        busy = true
        error = null
        try {
            if (signup) vm.signup(name, email, password, household, invite) else vm.login(email, password)
        } catch (e: Exception) {
            error = e.userMessage()
        } finally {
            busy = false
        }
    }

    Column(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Spacer(Modifier.height(12.dp))
        PitchHeader()
        Spacer(Modifier.height(4.dp))
        Text(
            if (signup) tr("One login for everything you do in sports. Next you’ll pick what that is: parent, player, coach, ref or league organizer.") else tr("Every kid, every team, every game, all in one place."),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (signup) OutlinedTextField(name, { name = it }, label = { Text(tr("Your name")) }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(email, { email = it }, label = { Text(tr("Email")) }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
        OutlinedTextField(password, { password = it }, label = { Text(tr("Password")) }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
        if (signup) {
            OutlinedTextField(invite, { invite = it.uppercase() }, label = { Text(tr("Invite code (optional)")) }, modifier = Modifier.fillMaxWidth())
            Text(tr("Got a code from a team, club or family member? Enter it to join them."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        ErrorText(error)
        Button(onClick = { submit() }, enabled = !busy && email.isNotBlank() && password.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
            Text(if (busy) tr("Please wait…") else if (signup) tr("Create account") else tr("Sign in"))
        }
        if (signup) {
            Text(
                tr("By creating an account you confirm you're 18 or older and agree to the terms and privacy policy. We'll email you a link to confirm your address."),
                style = MaterialTheme.typography.bodySmall,
            )
            Row {
                TextButton(onClick = { uriHandler.openUri(vm.webUrl("terms")) }) { Text(tr("Terms")) }
                TextButton(onClick = { uriHandler.openUri(vm.webUrl("privacy")) }) { Text(tr("Privacy policy")) }
            }
        } else {
            TextButton(onClick = { uriHandler.openUri(vm.webUrl("forgot")) }) { Text(tr("Forgot password?")) }
        }
        TextButton(onClick = { signup = !signup }) { Text(if (signup) tr("I already have an account") else tr("Create an account")) }
        if (!signup && BuildConfig.DEBUG) {
            Text(tr("Try a demo account"), style = MaterialTheme.typography.labelMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(tr("Ana") to "ana", tr("Leo (14)") to "leo", tr("Coach Dana") to "coach.dana").forEach { (label, who) ->
                    OutlinedButton(onClick = { email = "$who@demo.teamledger.app"; password = "teamledger-demo" }) { Text(label) }
                }
            }
        }
        TextButton(onClick = { editServer = true }) { Text(tr("Server: {0}", vm.server)) }
    }

    if (editServer) {
        var url by remember { mutableStateOf(vm.server) }
        AlertDialog(
            onDismissRequest = { editServer = false },
            title = { Text(tr("Server address")) },
            text = {
                Column {
                    Text(tr("The emulator reaches your computer's localhost at 10.0.2.2."), style = MaterialTheme.typography.bodySmall)
                    OutlinedTextField(url, { url = it }, singleLine = true)
                }
            },
            confirmButton = { TextButton(onClick = { scope.launch { vm.setServer(url) }; editServer = false }) { Text(tr("Save")) } },
            dismissButton = { TextButton(onClick = { editServer = false }) { Text(tr("Cancel")) } },
        )
    }
}

/** Mown-pitch panel with the pennant and the slogan, as on the web sign-in page. */
@Composable
private fun PitchHeader() {
    val paper = Color(0xFFEFEADC)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp))
            .drawBehind {
                val stripe = size.height / 6
                drawRect(Color(0xFF1D5B3C))
                for (i in 1 until 6 step 2) drawRect(Color(0xFF1A5336), topLeft = Offset(0f, i * stripe), size = Size(size.width, stripe))
                drawCircle(Color.White.copy(alpha = 0.16f), radius = size.height * 0.42f, center = Offset(size.width * 0.82f, size.height * 0.55f), style = Stroke(2.dp.toPx()))
                drawLine(Color.White.copy(alpha = 0.16f), Offset(size.width * 0.82f, 0f), Offset(size.width * 0.82f, size.height), 2.dp.toPx())
            }
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Image(painterResource(R.drawable.ic_launcher_foreground), null, Modifier.size(44.dp).padding(end = 4.dp))
            Text(buildAnnotatedString { append("TEAM"); withStyle(SpanStyle(color = Cone)) { append("LEDGER") } }, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 24.sp, color = paper)
        }
        Text(
            buildAnnotatedString { append(tr("EVERY KID.\nEVERY GAME.") + "\n"); withStyle(SpanStyle(color = Cone)) { append(tr("ONE CALENDAR.")) } },
            fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 38.sp, lineHeight = 40.sp, color = paper,
        )
    }
}
