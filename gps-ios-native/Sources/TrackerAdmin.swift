import SwiftUI

struct NativeAllowedTracker: Decodable, Identifiable {
    let deviceId: String
    let addedAt: String
    let addedBy: String?
    let source: String
    var id: String { deviceId }
    enum CodingKeys: String, CodingKey { case deviceId = "device_id", addedAt = "added_at", addedBy = "added_by", source }
}
struct NativeLoginAttempt: Decodable, Identifiable {
    let deviceId: String
    let firstSeen: String
    let lastSeen: String
    let attempts: Int
    let lastPeer: String?
    var id: String { deviceId }
    enum CodingKeys: String, CodingKey { case deviceId = "device_id", firstSeen = "first_seen", lastSeen = "last_seen", attempts; case lastPeer = "last_peer" }
}
struct NativeTrackerSettings: Decodable { let autoApprove: Bool; enum CodingKeys: String, CodingKey { case autoApprove = "auto_approve" } }
struct NativeAllowTrackerBody: Encodable { let device_id: String }
struct NativeAutoApproveBody: Encodable { let auto_approve: Bool }

struct NativeTrackerAdminView: View {
    @Environment(AppStore.self) private var store
    @State private var allowed: [NativeAllowedTracker] = []
    @State private var attempts: [NativeLoginAttempt] = []
    @State private var autoApprove = false
    @State private var imei = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        List {
            Section("New tracker policy") {
                Toggle("Automatically approve new trackers", isOn: Binding(
                    get: { autoApprove },
                    set: { value in Task { await setAutoApprove(value) } }
                ))
                Text(autoApprove ? "New tracker connections are admitted automatically." : "Unknown trackers are held until an administrator approves them.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section("Approve a tracker") {
                TextField("Tracker IMEI / device ID", text: $imei).textInputAutocapitalization(.never).autocorrectionDisabled()
                Button("Approve tracker") { Task { await allow() } }.disabled(busy || imei.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            Section("Waiting for approval · \(attempts.count)") {
                ForEach(attempts) { attempt in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(attempt.deviceId).font(.caption.monospaced()).fontWeight(.semibold)
                        Text("\(attempt.attempts) attempt(s) · last \(attempt.lastSeen)").font(.caption).foregroundStyle(.secondary)
                        HStack {
                            Button("Approve") { imei = attempt.deviceId; Task { await allow() } }
                            Button("Dismiss", role: .destructive) { Task { await dismiss(attempt.deviceId) } }
                        }.font(.caption)
                    }
                }
            }
            Section("Approved trackers · \(allowed.count)") {
                ForEach(allowed) { tracker in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(tracker.deviceId).font(.caption.monospaced()).fontWeight(.semibold)
                            Text("\(tracker.source.capitalized) · \(tracker.addedAt)").font(.caption2).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("Remove", role: .destructive) { Task { await remove(tracker.deviceId) } }
                            .font(.caption)
                    }
                }
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
        }
        .navigationTitle("Tracker approvals")
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard store.user?.isAdmin == true && !store.isViewingAs, let token = store.vault.read() else { return }
        do {
            async let a: [NativeAllowedTracker] = store.api.request("trackers/allowlist", token: token)
            async let b: [NativeLoginAttempt] = store.api.request("trackers/attempts", token: token)
            async let c: NativeTrackerSettings = store.api.request("trackers/settings", token: token)
            allowed = try await a
            attempts = try await b
            let settings = try await c
            autoApprove = settings.autoApprove
        } catch { self.error = error.localizedDescription }
    }

    private func allow() async {
        guard let token = store.vault.read() else { return }
        busy = true; defer { busy = false }
        do {
            let _: NativeAllowedTracker = try await store.api.send("trackers/allowlist", method: "POST", token: token, body: NativeAllowTrackerBody(device_id: imei.trimmingCharacters(in: .whitespaces)))
            imei = ""; error = nil; await load()
        } catch { self.error = error.localizedDescription }
    }
    private func remove(_ id: String) async {
        guard let token = store.vault.read() else { return }
        do { try await store.api.deleteNoContent("trackers/allowlist/\(id)", token: token); await load() }
        catch { self.error = error.localizedDescription }
    }
    private func dismiss(_ id: String) async {
        guard let token = store.vault.read() else { return }
        do { try await store.api.deleteNoContent("trackers/attempts/\(id)", token: token); await load() }
        catch { self.error = error.localizedDescription }
    }
    private func setAutoApprove(_ value: Bool) async {
        guard let token = store.vault.read() else { return }
        do {
            let result: NativeTrackerSettings = try await store.api.send("trackers/settings", method: "PUT", token: token, body: NativeAutoApproveBody(auto_approve: value))
            autoApprove = result.autoApprove
        } catch { self.error = error.localizedDescription }
    }
}
