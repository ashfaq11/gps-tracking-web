package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.AllowedTracker
import com.gpstracking.core.Forms
import com.gpstracking.core.LoginAttempt
import com.gpstracking.core.Order
import com.gpstracking.core.OrderUpdate
import com.gpstracking.core.Product
import com.gpstracking.core.ProductIn
import com.gpstracking.core.TrackerSettings
import com.gpstracking.core.User
import com.gpstracking.core.UserCreate
import com.gpstracking.core.UserUpdate
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Administrators: accounts, roles, vehicle access, switching an account off. */
@Composable
fun UsersScreen(app: App, onViewing: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    var users by remember { mutableStateOf<List<User>?>(null) }
    var editing by remember { mutableStateOf<User?>(null) }
    var creating by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        users = runCatching { app.api.users() }.onFailure { error = messageFor(it) }.getOrNull() ?: users
    }
    LaunchedEffect(Unit) { load() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Button(onClick = { creating = true; editing = null }) { Text("+ " + tr("native.users.new", "New user")) }
        ErrorText(error)
        if (creating || editing != null) {
            UserForm(
                app,
                user = editing,
                deviceIds = devices.map { it.deviceId to it.label },
                onCancel = { creating = false; editing = null },
                onSaved = {
                    creating = false
                    editing = null
                    error = null
                    scope.launch { load() }
                },
            )
        }
        val list = users
        if (list == null) SkeletonRows()
        list.orEmpty().forEach { u ->
            SectionCard(null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(u.displayName, fontWeight = FontWeight.SemiBold)
                        Muted("${u.username} · ${u.role}${if (!u.isActive) " · " + tr("native.users.off", "switched off") else ""}")
                        Muted("${u.devices.size} vehicle(s) · last sign-in ${agoText(parseTime(u.lastLoginAt))}")
                        // Sign-in only moves at sign-in; this moves while the person keeps using the app.
                        Muted("${tr("users.col.lastActive", "Last active")} ${agoText(parseTime(u.lastActiveAt))}")
                        // Which build each of their apps runs, so an old one is easy to spot.
                        if (u.appVersions.isNotEmpty()) {
                            Muted(
                                "${tr("users.col.app", "App")}: " + u.appVersions.joinToString(" · ") { v ->
                                    val name = when (v.platform) { "android" -> "Android"; "ios" -> "iOS"; "web" -> "Web"; else -> v.platform }
                                    "$name ${v.version}"
                                },
                            )
                        }
                    }
                    if (u.isActive && !u.isAdmin) {
                        // Support: see the app as this account sees it, read-only, for 30 minutes.
                        TextButton(onClick = {
                            scope.launch {
                                runCatching { app.api.viewAs(u.id) }
                                    .onSuccess {
                                        app.startView(it)
                                        onViewing()
                                    }
                                    .onFailure { error = messageFor(it) }
                            }
                        }) { Text(tr("viewas.button", "View as")) }
                    }
                    TextButton(onClick = { editing = u; creating = false }) { Text(tr("geofence.edit", "Edit")) }
                }
            }
        }
    }
}

/**
 * A new account, or changes to one. Each field is checked as the API would
 * before anything is sent: what to fix shows under the field, with a red
 * banner on top; the save itself answers with the green or red banner
 * (SavedNotice), and a refusal also stays above the buttons.
 */
@Composable
private fun UserForm(
    app: App,
    user: User?,
    deviceIds: List<Pair<String, String>>,
    onCancel: () -> Unit,
    onSaved: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var saving by remember(user) { mutableStateOf(false) }
    var saveError by remember(user) { mutableStateOf<String?>(null) }
    val fixFields = fixFieldsText()
    var username by remember(user) { mutableStateOf(user?.username.orEmpty()) }
    var fullName by remember(user) { mutableStateOf(user?.fullName.orEmpty()) }
    var email by remember(user) { mutableStateOf(user?.email.orEmpty()) }
    var mobile by remember(user) { mutableStateOf(user?.mobile.orEmpty()) }
    var password by remember(user) { mutableStateOf("") }
    var admin by remember(user) { mutableStateOf(user?.isAdmin == true) }
    var readOnly by remember(user) { mutableStateOf(user?.role == "viewer") }
    var disabledFeatures by remember(user) { mutableStateOf(user?.disabledFeatures.orEmpty()) }
    var active by remember(user) { mutableStateOf(user?.isActive != false) }
    var geofences by remember(user) { mutableStateOf(user?.geofenceEnabled == true) }
    var driving by remember(user) { mutableStateOf(user?.drivingEnabled == true) }
    var engineHours by remember(user) { mutableStateOf(user?.engineHoursEnabled == true) }
    var halts by remember(user) { mutableStateOf(user?.haltsEnabled == true) }
    val chosen = remember(user) { mutableStateListOf<String>().apply { addAll(user?.devices.orEmpty()) } }
    // Problems show once Save has been tapped, not while typing.
    var tried by remember(user) { mutableStateOf(false) }
    val problems = mapOf(
        "username" to if (user == null) Forms.username(username) else null,
        "fullName" to Forms.fullName(fullName),
        "email" to Forms.email(email),
        "mobile" to Forms.mobile(mobile),
        "password" to Forms.password(password, required = user == null),
    )
    fun shown(key: String) = if (tried) problems[key] else null

    SectionCard(if (user == null) tr("native.users.new", "New user") else user.username) {
        if (user == null) Field(required(tr("login.username", "Username")), username, error = problemText(shown("username"))) { username = it }
        Field(tr("signup.fullName", "Full name"), fullName, error = problemText(shown("fullName"))) { fullName = it }
        Field(tr("signup.email", "Email"), email, KeyboardType.Email, error = problemText(shown("email"))) { email = it }
        Field(tr("signup.mobile", "Mobile number"), mobile, KeyboardType.Phone, error = problemText(shown("mobile"))) { mobile = it }
        Field(
            if (user == null) required(tr("login.password", "Password")) else tr("native.users.newPassword", "New password (optional)"),
            password, KeyboardType.Password, secret = true, error = problemText(shown("password")),
        ) { password = it }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(tr("native.users.admin", "Administrator"), Modifier.weight(1f))
            Switch(checked = admin, onCheckedChange = { admin = it })
        }
        if (!admin) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(tr("users.role.viewer", "Read only"))
                    Muted(tr("users.role.viewer.hint", "Can see their vehicles but cannot change anything."))
                }
                Switch(checked = readOnly, onCheckedChange = { readOnly = it })
            }
        }
        if (user != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(tr("native.users.active", "Account active"), Modifier.weight(1f))
                Switch(checked = active, onCheckedChange = { active = it })
            }
        }
        if (!admin) {
            // An admin always has geofences; anyone else only once switched on here.
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(tr("users.field.geofences", "Geofences"))
                    Muted(tr("users.field.geofences.hint", "Let this account draw geofences, get their alerts and see the geofence report."))
                }
                Switch(checked = geofences, onCheckedChange = { geofences = it })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(tr("users.field.driving", "Driving report"))
                    Muted(tr("users.field.driving.hint", "Let this account see the driving report: score, overspeed, harsh events."))
                }
                Switch(checked = driving, onCheckedChange = { driving = it })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(tr("users.field.engineHours", "Engine hours"))
                    Muted(tr("users.field.engineHours.hint", "Let this account see the engine-hours report."))
                }
                Switch(checked = engineHours, onCheckedChange = { engineHours = it })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(tr("users.field.halts", "Halts report"))
                    Muted(tr("users.field.halts.hint", "Let this account see the halts report: every stop of a day, on a map."))
                }
                Switch(checked = halts, onCheckedChange = { halts = it })
            }
            // Everyday features: on unless switched off here.
            listOf(
                Triple("trend", "Weekly trend report", "Week-on-week distance, halts and score on the Reports page."),
                Triple("reports", "Trip report", "Distance, top speed and halts per vehicle, its CSV, and the Home last-24-hours card."),
                Triple("history", "History and replay", "The History page and route replay."),
                Triple("shop", "Order a tracker", "The shop page for ordering trackers."),
                Triple("share", "Share location", "Share-location links and buttons."),
                Triple("ai", "GPS AI assistant", "Allow this customer to ask AI questions about their fleet."),
            ).forEach { (key, title, hint) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(tr("users.feature.$key", title))
                        Muted(tr("users.feature.$key.hint", hint))
                    }
                    Switch(
                        checked = key !in disabledFeatures,
                        onCheckedChange = { on -> disabledFeatures = if (on) disabledFeatures - key else (disabledFeatures + key).distinct() },
                    )
                }
            }
            Text(tr("geofence.vehicles", "Vehicles"), fontWeight = FontWeight.SemiBold)
            deviceIds.forEach { (id, label) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = id in chosen, onCheckedChange = { on -> if (on) chosen += id else chosen -= id })
                    Text(label)
                }
            }
        }
        ErrorText(saveError)
        ButtonRow {
            Button(
                enabled = !saving,
                onClick = {
                    tried = true
                    if (problems.values.any { it != null }) {
                        app.notices.show(fixFields, isError = true)
                        return@Button
                    }
                    val role = if (admin) "admin" else if (readOnly) "viewer" else "user"
                    saving = true
                    saveError = null
                    scope.launch {
                        try {
                            if (user == null) {
                                app.api.createUser(
                                    UserCreate(username.trim(), password, fullName.trim().ifBlank { null }, email.trim().ifBlank { null }, mobile.trim().ifBlank { null }, role, chosen.toList(), geofenceEnabled = geofences, drivingEnabled = driving, engineHoursEnabled = engineHours, haltsEnabled = halts, disabledFeatures = disabledFeatures),
                                )
                            } else {
                                app.api.updateUser(
                                    user.id,
                                    UserUpdate(
                                        fullName = fullName.trim(),
                                        email = email.trim().ifBlank { null },
                                        mobile = mobile.trim().ifBlank { null },
                                        role = role,
                                        isActive = active,
                                        devices = chosen.toList(),
                                        password = password.ifBlank { null },
                                        geofenceEnabled = geofences,
                                        drivingEnabled = driving,
                                        engineHoursEnabled = engineHours,
                                        haltsEnabled = halts,
                                        disabledFeatures = disabledFeatures,
                                    ),
                                )
                            }
                            onSaved()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            saveError = messageFor(e)
                        } finally {
                            saving = false
                        }
                    }
                },
            ) { Text(if (saving) tr("native.saving", "Saving…") else tr("geofence.save", "Save")) }
            TextButton(onClick = onCancel) { Text(tr("geofence.cancel", "Cancel")) }
        }
    }
}

/** A tracker: its vehicle's name over the IMEI when it has one, else the IMEI alone. */
@Composable
private fun TrackerName(imei: String, name: String?) {
    if (name == null) {
        Text(imei, fontFamily = FontFamily.Monospace)
    } else {
        Text(name, fontWeight = FontWeight.SemiBold)
        Text(imei, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Administrators: which trackers may connect, and new ones waiting. */
@Composable
fun TrackersScreen(app: App) {
    val scope = rememberCoroutineScope()
    var allowed by remember { mutableStateOf<List<AllowedTracker>?>(null) }
    var waiting by remember { mutableStateOf<List<LoginAttempt>>(emptyList()) }
    var settings by remember { mutableStateOf<TrackerSettings?>(null) }
    var imei by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    // Names the vehicles were given (Devices), so a tracker reads as its vehicle.
    val names = app.fleet.devices.collectAsStateWithLifecycle().value
        .mapNotNull { d -> d.name?.takeIf { it.isNotBlank() }?.let { d.deviceId to it } }.toMap()

    suspend fun load() {
        try {
            allowed = app.api.allowedTrackers()
            waiting = app.api.loginAttempts()
            settings = app.api.trackerSettings()
            error = null
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(Unit) { load() }
    fun act(block: suspend () -> Unit) = scope.launch {
        runCatching { block() }.onFailure { error = messageFor(it) }
        load()
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ErrorText(error)
        settings?.let { s ->
            SectionCard(null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(tr("native.trackers.auto", "Auto-approve new trackers"), fontWeight = FontWeight.SemiBold)
                        Muted(tr("native.trackers.autoHint", "When on, any tracker that connects is accepted straight away."))
                    }
                    Switch(checked = s.autoApprove, onCheckedChange = { on -> act { app.api.setTrackerSettings(on) } })
                }
            }
        }
        SectionCard(tr("native.trackers.waiting", "Waiting for approval")) {
            if (waiting.isEmpty()) Muted(tr("native.trackers.noneWaiting", "No trackers waiting."))
            waiting.forEach { a ->
                HorizontalDivider()
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        TrackerName(a.deviceId, names[a.deviceId])
                        Muted("${a.attempts} tries · ${agoText(parseTime(a.lastSeen))}")
                    }
                    TextButton(onClick = { act { app.api.allowTracker(a.deviceId) } }) { Text(tr("native.trackers.approve", "Approve")) }
                    TextButton(onClick = { act { app.api.dismissAttempt(a.deviceId) } }) { Text(tr("native.trackers.dismiss", "Dismiss")) }
                }
            }
        }
        SectionCard(tr("native.trackers.allowed", "Approved trackers")) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Field(tr("settings.addDevice.placeholder", "Device IMEI"), imei, KeyboardType.Number, modifier = Modifier.weight(1f)) { imei = it.filter(Char::isDigit) }
                OutlinedButton(enabled = imei.length >= 10, onClick = { act { app.api.allowTracker(imei); imei = "" } }) { Text(tr("native.trackers.add", "Add")) }
            }
            val list = allowed
            if (list == null) SkeletonRows()
            list.orEmpty().forEach { t ->
                HorizontalDivider()
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        TrackerName(t.deviceId, names[t.deviceId])
                        Muted(listOfNotNull(t.source, t.addedBy, agoText(parseTime(t.addedAt))).joinToString(" · "))
                    }
                    TextButton(onClick = { act { app.api.removeTracker(t.deviceId) } }) { Text(tr("geofence.delete", "Remove"), color = MaterialTheme.colorScheme.error) }
                }
            }
        }
    }
}

private val NEXT_STATUS = mapOf("placed" to listOf("confirmed", "cancelled"), "confirmed" to listOf("shipped", "cancelled"), "shipped" to listOf("delivered"))

/** Administrators: customers' orders, and the trackers on sale. */
@Composable
fun OrdersAdminScreen(app: App) {
    val scope = rememberCoroutineScope()
    var orders by remember { mutableStateOf<List<Order>?>(null) }
    var products by remember { mutableStateOf<List<Product>>(emptyList()) }
    var filter by remember { mutableStateOf("open") }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        try {
            orders = app.api.orders()
            products = app.api.products()
            error = null
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ErrorText(error)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(listOf("open", "placed", "confirmed", "shipped", "delivered", "cancelled", "all")) { f ->
                FilterChip(selected = filter == f, onClick = { filter = f }, label = { Text(if (f == "open") tr("native.orders.open", "Open") else if (f == "all") tr("native.orders.all", "All") else statusLabel(f)) })
            }
        }
        SectionCard(tr("nav.orders", "Orders")) {
            val list = orders
            if (list == null) SkeletonRows()
            list.orEmpty().filter {
                when (filter) {
                    "all" -> true
                    "open" -> it.status in setOf("placed", "confirmed", "shipped")
                    else -> it.status == filter
                }
            }.forEach { order ->
                OrderCard(order, onCancel = null) {
                    var note by remember(order.id) { mutableStateOf("") }
                    var tracking by remember(order.id) { mutableStateOf(order.tracking.orEmpty()) }
                    var imeis by remember(order.id) { mutableStateOf(order.deviceIds.joinToString(", ")) }
                    val next = NEXT_STATUS[order.status].orEmpty()
                    if (next.isNotEmpty()) {
                        Field(tr("native.orders.note", "Note to customer"), note) { note = it }
                        Field(tr("native.shop.tracking", "Courier tracking"), tracking) { tracking = it }
                        Field(tr("native.orders.imeis", "Tracker IMEIs (comma separated)"), imeis) { imeis = it }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            next.forEach { status ->
                                OutlinedButton(onClick = {
                                    scope.launch {
                                        runCatching {
                                            app.api.updateOrder(
                                                order.id,
                                                OrderUpdate(
                                                    status = status,
                                                    note = note.ifBlank { null },
                                                    tracking = tracking.ifBlank { null },
                                                    deviceIds = imeis.split(',', ' ').map { it.trim() }.filter { it.isNotEmpty() }.ifEmpty { null },
                                                ),
                                            )
                                        }.onFailure { error = messageFor(it) }
                                        load()
                                    }
                                }) { Text(statusLabel(status)) }
                            }
                        }
                    }
                }
            }
        }
        ProductsSection(products) { id, body ->
            scope.launch {
                runCatching { if (id == null) app.api.createProduct(body) else app.api.updateProduct(id, body) }.onFailure { error = messageFor(it) }
                load()
            }
        }
    }
}

@Composable
private fun ProductsSection(products: List<Product>, onSave: (Long?, ProductIn) -> Unit) {
    var editing by remember { mutableStateOf<Product?>(null) }
    var adding by remember { mutableStateOf(false) }
    SectionCard(tr("native.products.title", "Products on sale")) {
        products.forEach { p ->
            HorizontalDivider()
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(p.name + if (!p.active) " · " + tr("native.products.hidden", "hidden") else "", fontWeight = FontWeight.SemiBold)
                    Muted(rupees(p.price))
                }
                TextButton(onClick = { editing = p; adding = false }) { Text(tr("geofence.edit", "Edit")) }
            }
        }
        if (editing == null && !adding) OutlinedButton(onClick = { adding = true }) { Text("+ " + tr("native.products.add", "Add product")) }
        if (editing != null || adding) {
            val p = editing
            var name by remember(p) { mutableStateOf(p?.name.orEmpty()) }
            var description by remember(p) { mutableStateOf(p?.description.orEmpty()) }
            var price by remember(p) { mutableStateOf(p?.price?.toString().orEmpty()) }
            var active by remember(p) { mutableStateOf(p?.active ?: true) }
            var tried by remember(p) { mutableStateOf(false) }
            val nameProblem = Forms.required(name)
            val priceProblem = Forms.price(price)
            Field(required(tr("geofence.name", "Name")), name, error = problemText(nameProblem.takeIf { tried })) { name = it }
            Field(tr("native.products.description", "Description"), description, singleLine = false) { description = it }
            Field(required(tr("native.products.price", "Price (₹)")), price, KeyboardType.Decimal, error = problemText(priceProblem.takeIf { tried })) { price = it }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(tr("native.products.onSale", "On sale"), Modifier.weight(1f))
                Switch(checked = active, onCheckedChange = { active = it })
            }
            ButtonRow {
                Button(onClick = {
                    tried = true
                    if (nameProblem != null || priceProblem != null) return@Button
                    onSave(p?.id, ProductIn(name.trim(), description.trim().ifBlank { null }, price.trim().toDouble(), active))
                    editing = null
                    adding = false
                }) { Text(tr("geofence.save", "Save")) }
                TextButton(onClick = { editing = null; adding = false }) { Text(tr("geofence.cancel", "Cancel")) }
            }
        }
    }
}
