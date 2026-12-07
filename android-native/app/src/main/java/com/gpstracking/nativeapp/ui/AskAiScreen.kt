@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.gpstracking.nativeapp.ui

import kotlinx.coroutines.CancellationException
import com.gpstracking.core.ApiException
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.gpstracking.core.AskTurn
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch

private data class AiChatMessage(val fromUser: Boolean, val text: String)

/** The web panel's quick questions (same i18n keys), shown four at a time. */
private val PROMPTS = listOf(
    "ai.prompt.today" to "Summarize my trips today.",
    "ai.prompt.latest" to "Show my vehicle’s latest location.",
    "ai.prompt.weekDistance" to "How many kilometres this week?",
    "ai.prompt.notMoved" to "Which vehicles have not moved recently?",
    "ai.prompt.yesterday" to "Where did my vehicle go yesterday?",
    "ai.prompt.monthDriving" to "Total driving time this month?",
    "ai.prompt.compare" to "Compare this week with last week.",
    "ai.prompt.mostTravelled" to "Which vehicle travelled the most?",
    "ai.prompt.longStops" to "Find trips with long stops.",
    "ai.prompt.longest" to "Show my longest trips.",
    "ai.prompt.monthlyReport" to "Generate my monthly travel report.",
    "ai.prompt.missingGps" to "Find missing GPS data.",
)

/** Native GPS AI chat. Availability and access are decided by the authenticated API. */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun AskAiScreen(app: App) {
    var enabled by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(Unit) {
        enabled = runCatching { app.api.aiStatus().enabled }.getOrDefault(false)
    }

    if (enabled == null) {
        Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            CircularProgressIndicator()
        }
        return
    }
    if (enabled != true) {
        Column(
            Modifier.fillMaxSize().padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(tr("native.ai.unavailable", "GPS AI is unavailable"), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            Text(
                tr("native.ai.unavailableHint", "This feature is not enabled for this account right now."),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
        return
    }

    val messages = remember { mutableStateListOf<AiChatMessage>() }
    var input by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    var promptOffset by remember { mutableStateOf(0) }
    val failedText = tr("ai.failed", "Could not get an answer. Try again shortly.")
    val context = androidx.compose.ui.platform.LocalContext.current
    val limitText = tr("native.ai.limit", "GPS AI has reached its free limit for now. Please try again in a little while.")
    val copiedText = tr("native.ai.copied", "Answer copied")

    fun request(question: String, history: List<AiChatMessage>, addUserMessage: Boolean) {
        if (sending || question.isBlank()) return
        if (addUserMessage) {
            messages.add(AiChatMessage(true, question))
            input = ""
        }
        sending = true
        error = null
        scope.launch {
            try {
                val turns = history.takeLast(10).map { AskTurn(if (it.fromUser) "user" else "model", it.text) }
                val answer = app.api.askAi(question, turns)
                messages.add(AiChatMessage(false, answer.answer))
            } catch (failure: CancellationException) {
                throw failure
            } catch (failure: Exception) {
                error = when {
                    // The free Gemini tier is used up (both models busy or out of quota).
                    failure is ApiException && failure.status == 503 -> limitText
                    // Our own per-account / everyone limits: the server's message says how long to wait.
                    failure is ApiException && failure.status == 429 -> failure.message?.takeIf { it.isNotBlank() } ?: limitText
                    failure is ApiException -> failure.message?.takeIf { it.isNotBlank() } ?: failedText
                    else -> failedText
                }
            } finally {
                sending = false
            }
        }
    }

    LaunchedEffect(messages.size, sending) {
        val last = messages.size + if (sending) 1 else 0
        if (last > 0) listState.animateScrollToItem(last - 1)
    }

    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(tr("ai.title", "GPS AI Assistant"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text(
            tr("ai.hint", "Ask GPS AI about your trips, vehicles, distance and driving activity."),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp, bottom = 8.dp),
        )

        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            state = listState,
            contentPadding = PaddingValues(vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (messages.isEmpty()) {
                item {
                    Column(Modifier.padding(vertical = 8.dp)) {
                        (0 until 4).map { PROMPTS[(promptOffset + it) % PROMPTS.size] }.forEach { (key, fallback) ->
                            val prompt = tr(key, fallback)
                            SuggestionChip(
                                onClick = { if (!sending) request(prompt, emptyList(), addUserMessage = true) },
                                label = { Text(prompt) },
                            )
                        }
                        TextButton(onClick = { promptOffset = (promptOffset + 4) % PROMPTS.size }) {
                            Text(tr("ai.more", "More suggestions"))
                        }
                    }
                }
            }
            itemsIndexed(messages) { _, message ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = if (message.fromUser) Arrangement.End else Arrangement.Start,
                ) {
                    Card(
                        // Long-press an answer to copy it.
                        modifier = Modifier.widthIn(max = 560.dp).clip(RoundedCornerShape(18.dp)).combinedClickable(
                            onClick = {},
                            onLongClick = {
                                if (!message.fromUser) {
                                    val clip = context.getSystemService(android.content.ClipboardManager::class.java)
                                    clip?.setPrimaryClip(android.content.ClipData.newPlainText("GPS AI", message.text))
                                    android.widget.Toast.makeText(context, copiedText, android.widget.Toast.LENGTH_SHORT).show()
                                }
                            },
                        ),
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(
                            containerColor = if (message.fromUser) MaterialTheme.colorScheme.primaryContainer
                            else MaterialTheme.colorScheme.surfaceVariant,
                        ),
                    ) {
                        Text(message.text, modifier = Modifier.padding(horizontal = 14.dp, vertical = 11.dp), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            if (sending) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        CircularProgressIndicator(modifier = Modifier.padding(4.dp), strokeWidth = 2.dp)
                        Text(tr("ai.thinking", "Thinking…"), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }

        error?.let { message ->
            Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            val lastQuestion = messages.lastOrNull()?.takeIf { it.fromUser }?.text
            if (lastQuestion != null) {
                TextButton(
                    onClick = { request(lastQuestion, messages.dropLast(1).toList(), addUserMessage = false) },
                    enabled = !sending,
                ) { Text(tr("native.tryAgain", "Try again")) }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedTextField(
                value = input,
                onValueChange = { input = it },
                modifier = Modifier.weight(1f),
                enabled = !sending,
                placeholder = { Text(tr("ai.placeholder", "Ask anything about your trips…")) },
                maxLines = 4,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = {
                    val question = input.trim()
                    if (question.isNotEmpty() && !sending) request(question, messages.toList(), addUserMessage = true)
                }),
            )
            Button(
                onClick = {
                    val question = input.trim()
                    if (question.isNotEmpty() && !sending) request(question, messages.toList(), addUserMessage = true)
                },
                enabled = input.isNotBlank() && !sending,
                modifier = Modifier.padding(bottom = 4.dp),
            ) { Text(tr("ai.send", "Send")) }
        }
        Text(
            tr("ai.footnote", "Answers use your recorded trip data. Check anything important."),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp),
        )
    }
}
