package com.gpstracking.nativeapp.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow

/** Whether the phone has a network that reaches the internet right now. */
class NetworkMonitor(context: Context) {
    private val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val state = MutableStateFlow(currentlyOnline())
    val online: StateFlow<Boolean> = state.asStateFlow()

    /** The network last seen reaching the internet; a different one later means the phone moved (or came back). */
    @Volatile
    private var usable: Network? = if (state.value) manager.activeNetwork else null

    private val backFlow = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /**
     * Each time a network that really reaches the internet takes over: back from offline, or a switch
     * (Wi-Fi to mobile data). Sockets opened on the old network are dead then, though nothing says so
     * until a ping times out -- the live feed reconnects on this instead (App, FleetRepository.onNetworkBack).
     */
    val back: SharedFlow<Unit> = backFlow.asSharedFlow()

    init {
        runCatching {
            manager.registerDefaultNetworkCallback(
                object : ConnectivityManager.NetworkCallback() {
                    // Not onAvailable: a network is "available" before Android has checked that it
                    // reaches the internet (a hotel Wi-Fi sign-in page, a SIM out of data). The
                    // capabilities follow at once and say whether it does.
                    override fun onLost(network: Network) {
                        if (network == usable) usable = null
                        state.value = currentlyOnline()
                    }

                    override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                        val ok = reachesInternet(caps)
                        state.value = ok
                        if (ok && network != usable) {
                            usable = network
                            backFlow.tryEmit(Unit)
                        }
                    }
                },
            )
        }
    }

    private fun currentlyOnline(): Boolean {
        val caps = manager.getNetworkCapabilities(manager.activeNetwork ?: return false) ?: return false
        return reachesInternet(caps)
    }

    /**
     * INTERNET alone only says the network is meant to reach it; VALIDATED says Android checked that it
     * does (no sign-in page in the way). Some VPNs never report VALIDATED though they work, so a VPN's
     * INTERNET is taken on trust.
     */
    private fun reachesInternet(caps: NetworkCapabilities): Boolean =
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL) &&
            (
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ||
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                )
}
