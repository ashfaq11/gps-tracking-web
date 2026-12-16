package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.core.PacketEntry
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

private const val PACKET_POLL_MS = 5_000L
private const val PACKET_KEEP = 200
private const val CAPTURE_MINUTES = 30

data class PacketLogState(
    val deviceId: String? = null,
    /** Null until the first answer; false on a server without packet capture. */
    val supported: Boolean? = null,
    val capturing: Boolean = false,
    val until: String? = null,
    /** Newest first. */
    val packets: List<PacketEntry> = emptyList(),
    val busy: Boolean = false,
    val error: String? = null,
    /** Bumped to look again right away (after a start or a stop). */
    val refresh: Int = 0,
)

@HiltViewModel
class PacketLogViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(PacketLogState())
    val state: StateFlow<PacketLogState> = _state.asStateFlow()

    /** Forgets everything, when the section leaves the screen. */
    fun clear() { _state.value = PacketLogState() }

    /** The poll loop: runs while the caller's lifecycle is started, and ends when nothing is being captured. */
    suspend fun poll(deviceId: String) {
        if (_state.value.deviceId != deviceId) _state.value = PacketLogState(deviceId = deviceId)
        while (true) {
            var again = false
            try {
                val newest = _state.value.packets.maxOfOrNull { it.id } ?: 0L
                val answer = api.trackerPackets(deviceId, newest)
                _state.update { s ->
                    val known = s.packets.map { it.id }.toSet()
                    val fresh = answer.packets.filter { it.id !in known }
                    s.copy(
                        supported = true,
                        capturing = answer.capturing,
                        until = answer.until,
                        error = null,
                        packets = if (fresh.isNotEmpty()) (fresh + s.packets).sortedByDescending { it.id }.take(PACKET_KEEP) else s.packets,
                    )
                }
                again = answer.capturing
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                if (e.status == 404 || e.status == 405) {
                    _state.update { it.copy(supported = false) }
                } else {
                    _state.update { it.copy(supported = it.supported ?: true, error = messageFor(e)) }
                    again = _state.value.capturing
                }
            } catch (e: Exception) {
                _state.update { it.copy(supported = it.supported ?: true, error = messageFor(e)) }
                again = _state.value.capturing
            }
            if (!again) break
            delay(PACKET_POLL_MS)
        }
    }

    fun act(deviceId: String, start: Boolean) {
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                val answer = if (start) api.startPacketCapture(deviceId, CAPTURE_MINUTES) else api.stopPacketCapture(deviceId)
                _state.update { it.copy(capturing = answer.capturing, until = answer.until, refresh = it.refresh + 1) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
            _state.update { it.copy(busy = false) }
        }
    }
}
