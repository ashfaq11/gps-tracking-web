package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Order
import com.gpstracking.core.OrderCreate
import com.gpstracking.core.Product
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What the shop screen shows besides the delivery form's text. */
data class ShopState(
    /** Null until the first answer. */
    val products: List<Product>? = null,
    val orders: List<Order> = emptyList(),
    val selected: Product? = null,
    val error: String? = null,
    val placed: String? = null,
)

@HiltViewModel
class ShopViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(ShopState())
    val state: StateFlow<ShopState> = _state.asStateFlow()

    init {
        viewModelScope.launch { load() }
    }

    private suspend fun load() {
        try {
            val products = api.products().filter { it.active }
            _state.update { it.copy(products = products) }
            val orders = api.orders()
            _state.update { it.copy(orders = orders) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
        }
    }

    fun select(product: Product) {
        _state.update { it.copy(selected = product) }
    }

    /** A form problem found on the device (nothing was sent). */
    fun showError(message: String) {
        _state.update { it.copy(error = message) }
    }

    fun placeOrder(order: OrderCreate, placedText: String) {
        viewModelScope.launch {
            try {
                api.placeOrder(order)
                _state.update { it.copy(placed = placedText, error = null, selected = null) }
                load()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }

    fun cancelOrder(id: Long) {
        viewModelScope.launch {
            try {
                api.cancelOrder(id)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.update { it.copy(error = messageFor(e)) }
            }
            load()
        }
    }
}
