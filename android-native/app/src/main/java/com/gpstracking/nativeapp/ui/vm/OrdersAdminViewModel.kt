package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Order
import com.gpstracking.core.OrderUpdate
import com.gpstracking.core.Product
import com.gpstracking.core.ProductIn
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class OrdersAdminState(
    val orders: List<Order>? = null,
    val products: List<Product> = emptyList(),
    val error: String? = null,
)

@HiltViewModel
class OrdersAdminViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(OrdersAdminState())
    val state: StateFlow<OrdersAdminState> = _state.asStateFlow()

    init { viewModelScope.launch { load() } }

    private suspend fun load() {
        try {
            val orders = api.orders()
            _state.update { it.copy(orders = orders) }
            val products = api.products()
            _state.update { it.copy(products = products, error = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
        }
    }

    fun updateOrder(id: Long, body: OrderUpdate) {
        viewModelScope.launch {
            runCatching { api.updateOrder(id, body) }.onFailure { e -> _state.update { it.copy(error = messageFor(e)) } }
            load()
        }
    }

    /** Creates a product when [id] is null, else updates it. */
    fun saveProduct(id: Long?, body: ProductIn) {
        viewModelScope.launch {
            runCatching { if (id == null) api.createProduct(body) else api.updateProduct(id, body) }
                .onFailure { e -> _state.update { it.copy(error = messageFor(e)) } }
            load()
        }
    }
}
