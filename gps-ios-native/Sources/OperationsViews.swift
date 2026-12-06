import SwiftUI
import MapKit

struct AlertsView: View {
    @Environment(AppStore.self) private var store
    @State private var alerts: [AlertItem] = []
    @State private var message: String?
    var body: some View {
        List(alerts) { alert in
            VStack(alignment: .leading, spacing: 5) {
                Text(alert.kind.replacingOccurrences(of: "_", with: " ").capitalized).fontWeight(.semibold)
                Text(alert.deviceId).font(.caption.monospaced()).foregroundStyle(.secondary)
                Text(alert.occurredAt).font(.caption).foregroundStyle(.secondary)
                if let detail = alert.message { Text(detail).font(.subheadline) }
            }.padding(.vertical, 4)
        }
        .overlay { if alerts.isEmpty { ContentUnavailableView("No alerts", systemImage: "bell", description: Text(message ?? "No alert records are available.")) } }
        .navigationTitle("Notifications")
        .task { await load() }
        .refreshable { await load() }
    }
    private func load() async {
        guard let token = store.vault.read() else { return }
        do { alerts = try await store.api.alerts(token: token).entries }
        catch { message = error.localizedDescription }
    }
}

struct GeofencesView: View {
    @Environment(AppStore.self) private var store
    @State private var fences: [Geofence] = []
    @State private var message: String?
    var body: some View {
        List(fences) { fence in
            VStack(alignment: .leading, spacing: 4) {
                Text(fence.name).fontWeight(.semibold)
                Text(fence.kind.capitalized + (fence.radiusM.map { " · \(Int($0)) m radius" } ?? "")).font(.caption).foregroundStyle(.secondary)
                Text("\(fence.deviceIds.count) assigned vehicles").font(.caption2).foregroundStyle(.secondary)
            }.padding(.vertical, 4)
        }
        .overlay { if fences.isEmpty { ContentUnavailableView("No geofences", systemImage: "mappin.and.ellipse", description: Text(message ?? "No geofences are assigned to this account.")) } }
        .navigationTitle("Geofences")
        .task { await load() }
        .refreshable { await load() }
    }
    private func load() async {
        guard store.user?.canUseGeofences == true, let token = store.vault.read() else { return }
        do { fences = try await store.api.geofences(token: token) }
        catch { message = error.localizedDescription }
    }
}
struct AdminUsersView: View {
    @Environment(AppStore.self) private var store
    @State private var users: [User] = []
    var body: some View {
        List(users) { user in
            VStack(alignment: .leading) {
                Text(user.displayName).fontWeight(.semibold)
                Text("\(user.username) · \(user.role)").font(.caption).foregroundStyle(.secondary)
            }
        }
        .navigationTitle("Users")
        .task {
            guard store.user?.isAdmin == true, let token = store.vault.read() else { return }
            users = (try? await store.api.users(token: token)) ?? []
        }
    }
}
