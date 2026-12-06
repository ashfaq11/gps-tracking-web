import Foundation
import Observation
import WidgetKit

@MainActor @Observable
final class AppStore {
    private(set) var user: User?
    private(set) var devices: [Device] = []
    private(set) var originalAdminToken: String?
    var isViewingAs: Bool { originalAdminToken != nil }
    var canMutate: Bool { !isViewingAs && user?.isReadOnly != true }
    private(set) var selectedFixes: [String: [Fix]] = [:]
    private(set) var report: TripReport?
    var error: String?
    var isLoading = false
    private var lastWidgetWriteAt = Date.distantPast
    let vault = TokenVault()
    let live = LiveFixStore()
    let api: APIClient
    var isAuthenticated: Bool { user != nil && vault.read() != nil }
    init() {
        let configured = Bundle.main.object(forInfoDictionaryKey: "API_BASE_URL") as? String ?? "https://gps-tracking-web.ashfaqonly1.workers.dev"
        api = APIClient(baseURL: URL(string: configured)!)
        live.onUnauthorized = { [weak self] in
            guard let self else { return }
            if self.isViewingAs { Task { await self.exitViewAs() } } else { self.signOut() }
        }
        live.onUpdate = { [weak self] in self?.writeWidgetSnapshot() }
    }
    func restoreSession() async {
        originalAdminToken = vault.readOriginal()
        guard let token = vault.read() else { return }
        do {
            user = try await api.me(token: token)
            live.start(baseURL: api.baseURL, token: token)
            await refreshFleet()
        } catch {
            if let original = originalAdminToken {
                originalAdminToken = nil
                vault.clearOriginal()
                vault.write(original)
                do {
                    user = try await api.me(token: original)
                    live.start(baseURL: api.baseURL, token: original)
                    await refreshFleet()
                } catch { signOut() }
            } else { signOut() }
        }
    }
    func signIn(username: String, password: String) async {
        isLoading = true; error = nil
        defer { isLoading = false }
        do {
            let result = try await api.login(username: username, password: password)
            vault.write(result.token); user = result.user
            live.start(baseURL: api.baseURL, token: result.token)
            await refreshFleet()
        } catch { self.error = error.localizedDescription }
    }
    func replaceUser(_ updated: User) { user = updated }
    func startViewAs(_ result: LoginResponse) {
        guard originalAdminToken == nil, let current = vault.read() else { return }
        originalAdminToken = current
        vault.writeOriginal(current)
        vault.write(result.token)
        user = result.user
        live.stop()
        live.start(baseURL: api.baseURL, token: result.token)
        devices = []
        Task { await refreshFleet() }
    }
    func exitViewAs() async {
        guard let token = originalAdminToken else { return }
        originalAdminToken = nil
        vault.clearOriginal()
        vault.write(token)
        live.stop()
        do {
            user = try await api.me(token: token)
            live.start(baseURL: api.baseURL, token: token)
            await refreshFleet()
        } catch { signOut() }
    }
    func replaceUser(_ updated: User) { user = updated }
    func acceptSession(_ result: LoginResponse) {
        originalAdminToken = nil
        vault.clearOriginal()
        vault.write(result.token)
        user = result.user
        live.start(baseURL: api.baseURL, token: result.token)
        Task { await refreshFleet() }
    }
    func signOut() { live.stop(); vault.clear(); originalAdminToken = nil; user = nil; devices = []; selectedFixes = [:]; report = nil }
    func refreshFleet() async {
        guard let token = vault.read() else { return }
        do {
            async let deviceRequest = api.devices(token: token)
            async let latestRequest = api.latestAll(token: token)
            let (freshDevices, latest) = try await (deviceRequest, latestRequest)
            devices = freshDevices.sorted { ($0.lastSeen ?? "") > ($1.lastSeen ?? "") }
            live.mergeSnapshot(latest)
            writeWidgetSnapshot()
            error = nil
        } catch { self.error = error.localizedDescription }
    }
    private func writeWidgetSnapshot() {
        guard Date.now.timeIntervalSince(lastWidgetWriteAt) >= 30 else { return }
        lastWidgetWriteAt = .now
        let vehicles = devices.map { device -> WidgetVehicleSnapshot in
            let fix = live.latest[device.id]
            return WidgetVehicleSnapshot(
                deviceID: device.id,
                label: device.label,
                lastSeen: device.lastSeen,
                ignition: fix?.ignition ?? device.ignition,
                speedKmh: fix?.speedKmh,
                latitude: fix?.latitude,
                longitude: fix?.longitude
            )
        }
        let snapshot = WidgetFleetSnapshot(generatedAt: .now, vehicles: vehicles)
        if let data = try? JSONEncoder().encode(snapshot) {
            UserDefaults(suiteName: "group.com.gpstracking.ios")?.set(data, forKey: "fleet.snapshot")
            WidgetCenter.shared.reloadAllTimelines()
        }
    }
    func loadHistory(for device: Device, since: Date = Calendar.current.date(byAdding: .day, value: -1, to: .now) ?? .now) async {
        guard let token = vault.read() else { return }
        do { selectedFixes[device.id] = try await api.locations(token: token, deviceID: device.id, since: since) }
        catch { self.error = error.localizedDescription }
    }
    func loadReport(days: Int = 1) async {
        guard let token = vault.read() else { return }
        let end = Date(), start = Calendar.current.date(byAdding: .day, value: -days, to: end) ?? end
        do { report = try await api.tripReport(token: token, since: start, until: end) }
        catch { self.error = error.localizedDescription }
    }
}
