import SwiftUI

struct NativeTrackerIntervalSetting: Decodable {
    let movingS: Int
    let parkedS: Int
    let status: String
    let at: String?
    enum CodingKeys: String, CodingKey { case movingS = "moving_s", parkedS = "parked_s", status, at }
}
struct NativeTrackerIntervalRow: Decodable, Identifiable {
    let deviceId: String
    let name: String?
    let lastSeen: String?
    let current: NativeTrackerIntervalSetting?
    let pending: NativeTrackerIntervalSetting?
    let lastError: String?
    var id: String { deviceId }
    enum CodingKeys: String, CodingKey { case deviceId = "device_id", name, lastSeen = "last_seen", current, pending, lastError = "last_error" }
}
struct NativeTrackerIntervalsBody: Encodable { let device_ids: [String]; let moving_s: Int; let parked_s: Int? }

struct NativeTrackerIntervalsView: View {
    @Environment(AppStore.self) private var store
    @State private var rows: [NativeTrackerIntervalRow] = []
    @State private var selected = Set<String>()
    @State private var movingSeconds = "30"
    @State private var parkedSeconds = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        Form {
            Section("Bulk reporting interval") {
                TextField("Moving interval (seconds)", text: $movingSeconds).keyboardType(.numberPad)
                TextField("Parked interval (optional seconds)", text: $parkedSeconds).keyboardType(.numberPad)
                Text("Leave parked interval blank to preserve each tracker’s current parked interval. The server queues commands for selected devices.")
                    .font(.footnote).foregroundStyle(.secondary)
                Button("Queue interval for selected") { Task { await update() } }
                    .disabled(busy || selected.isEmpty || Int(movingSeconds) == nil)
            }
            Section("Select trackers · \(selected.count)") {
                ForEach(rows) { row in
                    Toggle(isOn: Binding(
                        get: { selected.contains(row.deviceId) },
                        set: { if $0 { selected.insert(row.deviceId) } else { selected.remove(row.deviceId) } }
                    )) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(store.devices.first(where: { $0.id == row.deviceId })?.label ?? row.deviceId)
                                .fontWeight(.medium)
                            if let pending = row.pending {
                                Text("Pending · Moving \(pending.movingS)s · Parked \(pending.parkedS)s · \(pending.status)")
                                    .font(.caption).foregroundStyle(.orange)
                            } else if let current = row.current {
                                Text("Current · Moving \(current.movingS)s · Parked \(current.parkedS)s")
                                    .font(.caption).foregroundStyle(.secondary)
                            } else {
                                Text("Tracker default interval · \(row.lastSeen ?? "No recent report")")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                            if let lastError = row.lastError { Text(lastError).font(.caption2).foregroundStyle(.red) }
                        }
                    }
                }
            }
            if let error { Text(error).foregroundStyle(.red) }
            if busy { ProgressView() }
        }
        .navigationTitle("Tracker report rate")
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard store.user?.isAdmin == true && !store.isViewingAs, let token = store.vault.read() else { return }
        do { rows = try await store.api.request("tracker-intervals", token: token) }
        catch { self.error = error.localizedDescription }
    }
    private func update() async {
        guard let token = store.vault.read(), let seconds = Int(movingSeconds), seconds >= 5 else { error = "Enter a valid moving interval of at least 5 seconds."; return }
        if !parkedSeconds.isEmpty, (Int(parkedSeconds) ?? 0) < 5 { error = "Parked interval must be at least 5 seconds."; return }
        busy = true; defer { busy = false }
        do {
            let _: APIValue = try await store.api.send(
                "tracker-intervals", method: "POST", token: token,
                body: NativeTrackerIntervalsBody(device_ids: Array(selected), moving_s: seconds, parked_s: parkedSeconds.isEmpty ? nil : Int(parkedSeconds))
            )
            selected.removeAll(); error = nil; await load()
        } catch { self.error = error.localizedDescription }
    }
}
