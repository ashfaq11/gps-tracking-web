package com.gpstracking.core

import kotlinx.serialization.Serializable

/** Availability of the server-configured Ask AI feature. The Gemini key never reaches the app. */
@Serializable
data class AiStatus(val enabled: Boolean)

/** One turn in the short Ask AI conversation history. */
@Serializable
data class AskTurn(val role: String, val text: String)

/** The mobile client's request to the existing, account-scoped Ask AI endpoint. */
@Serializable
data class AskRequest(val question: String, val history: List<AskTurn> = emptyList())

/** The answer returned by the existing Ask AI endpoint. */
@Serializable
data class AskResponse(val answer: String)
