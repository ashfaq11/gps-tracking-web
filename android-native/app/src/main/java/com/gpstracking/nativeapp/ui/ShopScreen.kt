package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.gpstracking.core.Forms
import com.gpstracking.core.Order
import com.gpstracking.core.OrderCreate
import com.gpstracking.core.Product
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

fun rupees(amount: Double): String {
    val format = NumberFormat.getCurrencyInstance(Locale("en", "IN"))
    format.maximumFractionDigits = if (amount % 1.0 == 0.0) 0 else 2
    return format.format(amount)
}

/** Order a tracker (cash on delivery) and follow your orders. */
@Composable
fun ShopScreen(app: App) {
    val scope = rememberCoroutineScope()
    var products by remember { mutableStateOf<List<Product>?>(null) }
    var orders by remember { mutableStateOf<List<Order>>(emptyList()) }
    var selected by remember { mutableStateOf<Product?>(null) }
    var quantity by remember { mutableIntStateOf(1) }
    var contact by remember { mutableStateOf(app.session.user.value?.displayName.orEmpty()) }
    var phone by remember { mutableStateOf(app.session.user.value?.mobile.orEmpty()) }
    var address by remember { mutableStateOf("") }
    var city by remember { mutableStateOf("") }
    var state by remember { mutableStateOf("") }
    var pincode by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var placed by remember { mutableStateOf<String?>(null) }
    // Problems show once "Place order" has been tapped, not while typing.
    var tried by remember { mutableStateOf(false) }
    val problems = mapOf(
        "contact" to Forms.required(contact),
        "phone" to Forms.mobile(phone, required = true),
        "address" to Forms.address(address),
        "city" to Forms.required(city),
        "pincode" to Forms.pincode(pincode),
    )
    fun shown(key: String) = if (tried) problems[key] else null
    val fixFields = fixFieldsText()

    suspend fun load() {
        try {
            products = app.api.products().filter { it.active }
            orders = app.api.orders()
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Muted(tr("native.shop.tagline", "Delivered to your door. Pay cash on delivery."))
        SectionCard(tr("native.shop.choose", "Choose a tracker")) {
            val list = products
            if (list == null) SkeletonRows(3) else if (list.isEmpty()) Muted(tr("native.shop.none", "No trackers on sale right now."))
            list.orEmpty().forEach { p ->
                Card(
                    Modifier.fillMaxWidth().clickable { selected = p },
                    colors = CardDefaults.cardColors(
                        containerColor = if (selected?.id == p.id) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                    ),
                ) {
                    Column(Modifier.padding(14.dp)) {
                        Text(p.name, fontWeight = FontWeight.SemiBold)
                        Text(rupees(p.price), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleLarge)
                        p.description?.let { Muted(it) }
                    }
                }
            }
        }

        selected?.let { product ->
            SectionCard(tr("native.shop.delivery", "Delivery details")) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(tr("native.shop.quantity", "Quantity"))
                    OutlinedButton(onClick = { if (quantity > 1) quantity-- }) { Text("−") }
                    Text("$quantity", style = MaterialTheme.typography.titleMedium)
                    OutlinedButton(onClick = { if (quantity < 10) quantity++ }) { Text("+") }
                    Text(rupees(product.price * quantity), fontWeight = FontWeight.SemiBold)
                }
                Field(required(tr("signup.fullName", "Name")), contact, error = problemText(shown("contact"))) { contact = it }
                Field(required(tr("signup.mobile", "Mobile number")), phone, KeyboardType.Phone, error = problemText(shown("phone"))) { phone = it }
                Field(required(tr("native.shop.address", "Address")), address, singleLine = false, error = problemText(shown("address"))) { address = it }
                Field(required(tr("native.shop.city", "City")), city, error = problemText(shown("city"))) { city = it }
                Field(tr("native.shop.state", "State"), state) { state = it }
                Field(required(tr("native.shop.pincode", "PIN code")), pincode, KeyboardType.Number, error = problemText(shown("pincode"))) { pincode = it.filter(Char::isDigit).take(6) }
                Field(tr("native.shop.notes", "Notes for delivery (optional)"), notes) { notes = it }
                ErrorText(error)
                placed?.let { Text(it, color = StatusColors.live) }
                val placedText = tr("native.shop.placed", "Order placed. We'll call you to confirm.")
                Button(
                    onClick = {
                        tried = true
                        if (problems.values.any { it != null }) {
                            error = fixFields
                            return@Button
                        }
                        scope.launch {
                            try {
                                app.api.placeOrder(
                                    OrderCreate(product.id, quantity, contact.trim(), phone.trim(), address.trim(), city.trim(), state.trim().ifBlank { null }, pincode, notes.trim().ifBlank { null }),
                                )
                                placed = placedText
                                error = null
                                selected = null
                                load()
                            } catch (e: Exception) {
                                error = messageFor(e)
                            }
                        }
                    },
                ) { Text(tr("native.shop.place", "Place order") + " · " + rupees(product.price * quantity)) }
            }
        }

        SectionCard(tr("native.shop.myOrders", "My orders")) {
            if (orders.isEmpty()) Muted(tr("native.shop.noOrders", "No orders yet."))
            orders.forEach { order ->
                val cancel: (() -> Unit)? = if (order.status == "placed") {
                    {
                        scope.launch {
                            runCatching { app.api.cancelOrder(order.id) }.onFailure { error = messageFor(it) }
                            load()
                        }
                    }
                } else {
                    null
                }
                OrderCard(order, onCancel = cancel)
            }
        }
    }
}

@Composable
fun OrderCard(order: Order, onCancel: (() -> Unit)?, extra: @Composable () -> Unit = {}) {
    HorizontalDivider()
    Column(Modifier.padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("#${order.id} · ${order.productName} × ${order.quantity}", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text(statusLabel(order.status), color = MaterialTheme.colorScheme.primary)
        }
        Muted("${rupees(order.total)} · ${tr("native.shop.cod", "Cash on delivery")} · ${parseTime(order.createdAt)?.let { formatDateTime(it) } ?: ""}")
        order.username?.let { Muted("${order.contactName} · ${order.phone} · $it") }
        order.tracking?.let { Text("${tr("native.shop.tracking", "Courier tracking")}: $it") }
        if (order.deviceIds.isNotEmpty()) Muted("IMEI: " + order.deviceIds.joinToString(", "))
        order.events.forEach { e -> Muted("• ${statusLabel(e.status)} ${parseTime(e.changedAt)?.let { formatDateTime(it) } ?: ""}${e.note?.let { " · $it" } ?: ""}") }
        extra()
        if (onCancel != null) TextButton(onClick = onCancel) { Text(tr("native.shop.cancel", "Cancel order"), color = MaterialTheme.colorScheme.error) }
    }
}

@Composable
fun statusLabel(status: String): String = when (status) {
    "placed" -> tr("native.order.placed", "Placed")
    "confirmed" -> tr("native.order.confirmed", "Confirmed")
    "shipped" -> tr("native.order.shipped", "Shipped")
    "delivered" -> tr("native.order.delivered", "Delivered")
    else -> tr("native.order.cancelled", "Cancelled")
}
