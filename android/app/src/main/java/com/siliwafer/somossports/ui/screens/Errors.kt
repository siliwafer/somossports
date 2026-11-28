package com.siliwafer.somossports.ui.screens

/**
 * What to show for an error, or null when there's nothing to tell: the request was cancelled
 * because the screen recomposed or closed (coroutines say "cancelled", which isn't a problem).
 */
fun Throwable.userMessage(): String? = if (this is kotlinx.coroutines.CancellationException) null else message
