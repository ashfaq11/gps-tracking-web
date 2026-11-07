package com.gpstracking.core

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import java.time.Instant
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ApiClientTest {
    private val server = MockWebServer()
    private var token: String? = "tok"
    private lateinit var api: ApiClient

    @BeforeTest
    fun start() {
        server.start()
        api = ApiClient(server.url("/").toString(), { token })
    }

    @AfterTest
    fun stop() = server.shutdown()

    @Test
    fun logsInAndSendsTheBearerTokenAfterwards() = runBlocking {
        token = null
        server.enqueue(
            MockResponse().setBody(
                """{"token":"abc","expires_at":"2026-11-01T00:00:00Z","user":{"id":2,"username":"ravi","full_name":"Ravi Kumar","role":"user","devices":["1"],"extra":1}}""",
            ),
        )
        val login = api.login(" ravi ", "pw")
        assertEquals("abc", login.token)
        assertEquals("Ravi Kumar", login.user.displayName)
        val request = server.takeRequest()
        assertEquals("/api/v1/auth/login", request.path)
        assertTrue(request.body.readUtf8().contains("\"username\":\"ravi\""))

        token = "abc"
        server.enqueue(MockResponse().setBody("""[{"device_id":"1","name":"Truck","fix_count":3}]"""))
        assertEquals("Truck", api.devices().single().label)
        assertEquals("Bearer abc", server.takeRequest().getHeader("Authorization"))
    }

    @Test
    fun readsTheEngineHoursReport() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """{"since":"2026-11-03T00:00:00Z","until":"2026-11-04T00:00:00Z","total_hours":5.5,"devices":[{"device_id":"jcb-1","engine_hours":5.5,"sessions":2,"longest_session_hours":4.0,"days":[{"day":"2026-11-03","hours":5.5}]}]}""",
            ),
        )
        val report = api.engineHours(Instant.parse("2026-11-03T00:00:00Z"), Instant.parse("2026-11-04T00:00:00Z"))
        assertEquals(5.5, report.totalHours)
        assertEquals(2, report.devices.single().sessions)
        assertEquals("2026-11-03", report.devices.single().days.single().day)
        assertTrue(server.takeRequest().path!!.startsWith("/api/v1/stats/engine-hours?"))
    }

    @Test
    fun savingDatesKeepsTheSubscriptionAsItWas() = runBlocking {
        val sub = """{"device_id":"1","subscription_end_date":%s,"subscription_status":"active","installed_at":null,"sim_expiry_date":"2027-03-31T00:00:00Z"}"""
        // Metered: the end date goes back unchanged, nothing else is called.
        server.enqueue(MockResponse().setBody(sub.format("\"2027-01-01T00:00:00Z\"")))
        api.setDeviceDates("1", DeviceSubscription("1", subscriptionEndDate = "2027-01-01T00:00:00Z"), null, "2027-03-31")
        val put = server.takeRequest()
        assertEquals("PUT", put.method)
        val body = put.body.readUtf8()
        assertTrue(body.contains("\"subscription_end_date\":\"2027-01-01T00:00:00Z\""), body)
        assertTrue(body.contains("\"sim_expiry_date\":\"2027-03-31T00:00:00Z\""), body)
        assertEquals(1, server.requestCount)

        // Unmetered: the PUT would start a one-year term, so it is lifted again.
        server.enqueue(MockResponse().setBody(sub.format("\"2027-10-20T00:00:00Z\"")))
        server.enqueue(MockResponse().setBody(sub.format("null")))
        val after = api.setDeviceDates("1", DeviceSubscription("1"), null, "2027-03-31")
        assertEquals("PUT", server.takeRequest().method)
        assertEquals("DELETE", server.takeRequest().method)
        assertEquals(null, after.subscriptionEndDate)
        assertEquals("2027-03-31T00:00:00Z", after.simExpiryDate)
    }

    @Test
    fun logoutSendsTheTokenItWasGivenEvenAfterThePhoneForgotIt() = runBlocking {
        token = null // already cleared on the phone
        server.enqueue(MockResponse().setResponseCode(204))
        api.logout("old-token")
        val request = server.takeRequest()
        assertEquals("/api/v1/auth/logout", request.path)
        assertEquals("Bearer old-token", request.getHeader("Authorization"))

        // No token at all: nothing to end, no request.
        api.logout(null)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun walksBackThroughHistoryPagesWithoutDuplicates() = runBlocking {
        fun page(vararg ids: Long) = ids.joinToString(",", "[", "]") {
            """{"id":$it,"device_id":"1","latitude":1,"longitude":2,"received_at":"2026-10-11T0$it:00:00Z"}"""
        }
        server.enqueue(MockResponse().setBody(page(5, 4)))
        server.enqueue(MockResponse().setBody(page(4, 3)))
        server.enqueue(MockResponse().setBody(page(2)))
        val fixes = api.history("1", Instant.parse("2026-10-11T00:00:00Z"), Instant.parse("2026-10-11T18:00:00Z"), pageSize = 2, slice = null)
        assertEquals(listOf(5L, 4L, 3L, 2L), fixes.map { it.id })
        server.takeRequest()
        val second = server.takeRequest().requestUrl!!
        assertEquals("2026-10-11T04:00:00Z", second.queryParameter("until"))
        assertEquals("2026-10-11T00:00:00Z", second.queryParameter("since"))
    }

    @Test
    fun aLongWindowIsFetchedInPiecesAndComesBackWholeNewestFirst() = runBlocking {
        val base = Instant.parse("2026-10-11T00:00:00Z")
        // One fix an hour, id = the hour; both ends of a window are inclusive, as on the server.
        server.dispatcher = object : okhttp3.mockwebserver.Dispatcher() {
            override fun dispatch(request: okhttp3.mockwebserver.RecordedRequest): MockResponse {
                val url = request.requestUrl!!
                val since = Instant.parse(url.queryParameter("since")!!)
                val until = Instant.parse(url.queryParameter("until")!!)
                val hours = (9 downTo 0).filter { val at = base.plusSeconds(it * 3600L); !at.isBefore(since) && !at.isAfter(until) }
                return MockResponse().setBody(
                    hours.joinToString(",", "[", "]") {
                        """{"id":$it,"device_id":"1","latitude":1,"longitude":2,"received_at":"${base.plusSeconds(it * 3600L)}"}"""
                    },
                )
            }
        }
        val fixes = api.history("1", base, base.plusSeconds(9 * 3600L))
        // The boundary hours belong to two pieces and appear once.
        assertEquals((9L downTo 0L).toList(), fixes.map { it.id })
        // 9 h in 2 h pieces: five requests, not one walk of pages.
        assertEquals(5, server.requestCount)
        // A short window is not split.
        assertEquals(1, ApiClient.historyPieces(base, base.plusSeconds(3 * 3600L), ApiClient.HISTORY_SLICE).size)
    }

    @Test
    fun pollsForGeofenceCrossingsNewerThanTheLastSeen() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """[{"id":13,"geofence_id":7,"geofence_name":"Depot","device_id":"1","kind":"enter","latitude":1,"longitude":2,"occurred_at":"2026-10-11T05:00:00Z","alerted":true}]""",
            ),
        )
        val crossing = api.geofenceEvents(limit = 50, afterId = 12).single()
        assertEquals("Depot", crossing.geofenceName)
        assertTrue(crossing.alerted)
        val url = server.takeRequest().requestUrl!!
        assertEquals("/api/v1/geofences/events", url.encodedPath)
        assertEquals("12", url.queryParameter("after_id"))
        assertEquals("50", url.queryParameter("limit"))
    }

    @Test
    fun aRefusedFormSaysWhichFieldInWords() = runBlocking {
        server.enqueue(
            MockResponse().setResponseCode(422).setBody(
                """{"detail":[{"type":"string_pattern_mismatch","loc":["body","email"],"msg":"String should match pattern '^[^@\\\\s]+@'","input":"x"}]}""",
            ),
        )
        assertEquals("Email is not valid.", assertFailsWith<ApiException> { api.devices() }.message)
        server.enqueue(
            MockResponse().setResponseCode(422).setBody(
                """{"detail":[{"type":"value_error","loc":["body","password"],"msg":"Value error, Use at least 8 characters.","input":"x"}]}""",
            ),
        )
        assertEquals("Use at least 8 characters.", assertFailsWith<ApiException> { api.devices() }.message)
        server.enqueue(
            MockResponse().setResponseCode(422).setBody(
                """{"detail":[{"type":"string_too_long","loc":["body","full_name"],"msg":"String should have at most 120 characters"}]}""",
            ),
        )
        assertEquals("Full name: string should have at most 120 characters", assertFailsWith<ApiException> { api.devices() }.message)
    }

    @Test
    fun readsALogFileAPageAtATime() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """{"name":"19102026_25102026.log","page":2,"size":50,"total":51,"pages":2,"entries":[{"line":1,"at":"2026-10-22T04:30:00Z","level":"ERROR","source":"api","logger":"api.error","request_id":"3f9a1c0b7e21","message":"it broke","details":"Traceback ..."}]}""",
            ),
        )
        val page = api.logEntries("19102026_25102026.log", page = 2, level = "ERROR", query = " abc ")
        assertEquals(2, page.pages)
        assertEquals("3f9a1c0b7e21", page.entries.single().requestId)
        val url = server.takeRequest().requestUrl!!
        assertEquals("/api/v1/logs/19102026_25102026.log/entries", url.encodedPath)
        assertEquals("2", url.queryParameter("page"))
        assertEquals("ERROR", url.queryParameter("level"))
        assertEquals("abc", url.queryParameter("q"))
    }

    @Test
    fun surfacesTheApisOwnErrorMessage() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"detail":"Invalid username or password","request_id":"x"}"""))
        val error = assertFailsWith<ApiException> { api.login("a", "b") }
        assertTrue(error.isUnauthorized)
        assertEquals("Invalid username or password", error.message)
    }
}
