import SwiftUI

struct NativeTrackerIntervalRow: Decodable, Identifiable {
    let deviceId: String
    let movingS: Int
    let parkedS: Int
    let status: String
    let updatedAt: String?
    var id: String { deviceId }
    enum CodingKeys: String, CodingKey { case deviceId = "device_id", movingS = "moving_s", parkedS = "parked_s", status; case updatedAt = "updated_at" }
}
struct NativeTrackerIntervalsBody: Encodable { let device_ids: [String]; let moving_s: Int }

struct NativeTrackerIntervalsView: View {
    @Environment(AppStore.self) private var store
    @State private var rows: [NativeTrackerIntervalRow] = []
    @State private var selected = Set<String>()
    @State private var movingSeconds = "30"
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        Form {
            Section("Bulk reporting interval") {
                TextField("Moving interval (seconds)", text: $movingSeconds).keyboardType(.numberPad)
                Text("The server queues a tracker command for every selected device.")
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
                            Text("Moving \(row.movingS)s · Parked \(row.parkedS)s · \(row.status.capitalized)")
                                .font(.caption).foregroundStyle(.secondary)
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
        guard store.user?.isAdmin == true, let token = store.vault.read() else { return }
        do { rows = try await store.api.request("tracker-intervals", token: token) }
        catch { self.error = error.localizedDescription }
    }
    private func update() async {
        guard let token = store.vault.read(), let seconds = Int(movingSeconds), seconds >= 5 else { error = "Enter a valid interval of at least 5 seconds."; return }
        busy = true; defer { busy = false }
        do {
            let _: APIValue = try await store.api.send(
                "tracker-intervals", method: "POST", token: token,
                body: NativeTrackerIntervalsBody(device_ids: Array(selected), moving_s: seconds)
            )
            selected.removeAll(); error = nil; await load()
        } catch { self.error = error.localizedDescription }
    }
}
