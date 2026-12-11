import SwiftUI

// Dedicated admin screens that mirror android-native (Renewals, Archive vehicles,
// Trackers needing attention, App crashes, System health).

private func daysUntil(_ day: String?) -> Int? {
    guard let day, day.count >= 10 else { return nil }
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.timeZone = TimeZone(identifier: "Asia/Kolkata")
    formatter.dateFormat = "yyyy-MM-dd"
    guard let date = formatter.date(from: String(day.prefix(10))) else { return nil }
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "Asia/Kolkata") ?? .current
    return cal.dateComponents([.day], from: cal.startOfDay(for: .now), to: date).day
}

private func renewalColor(_ days: Int?) -> Color {
    guard let days else { return .secondary }
    if days <= 7 { return .red }
    if days <= 30 { return .orange }
    return .secondary
}

// MARK: - Renewals

struct AdminRenewalsView: View {
    @Environment(AppStore.self) private var store
    @State private var window = 30
    @State private var loading = false

    private struct Row: Identifiable {
        let device: Device; let sub: Int?; let sim: Int?
        var id: String { device.id }
        var soonest: Int? { [sub, sim].compactMap { $0 }.min() }
    }

    private var rows: [Row] {
        store.devices
            .map { Row(device: $0, sub: daysUntil($0.subscriptionEndDate), sim: daysUntil($0.simExpiryDate)) }
            .filter { ($0.soonest ?? Int.max) <= window }
            .sorted { ($0.soonest ?? Int.max) < ($1.soonest ?? Int.max) }
    }

    var body: some View {
        let shown = rows
        let expired = shown.filter { ($0.soonest ?? 1) < 0 }.count
        List {
            Section {
                Text("Subscriptions and SIMs that end soon or already have, soonest first. Select a vehicle to renew.")
                    .font(.footnote).foregroundStyle(.secondary)
                Picker("Window", selection: $window) {
                    Text("7 days").tag(7); Text("30 days").tag(30); Text("60 days").tag(60)
                }.pickerStyle(.segmented)
                Text("\(shown.count) to renew in the next \(window) days, \(expired) already expired.").font(.subheadline.weight(.semibold))
            }
            ForEach(shown) { row in
                NavigationLink { NativeDeviceControlView(device: row.device) } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(row.device.label).fontWeight(.semibold)
                        if let owner = row.device.ownerUsername { Text("Owner: \(owner)").font(.caption).foregroundStyle(.secondary) }
                        if let days = row.sub, days <= window {
                            Text(line("Subscription", days, row.device.subscriptionEndDate)).font(.subheadline.weight(.medium)).foregroundStyle(renewalColor(days))
                        }
                        if let days = row.sim, days <= window {
                            Text(line("SIM", days, row.device.simExpiryDate)).font(.subheadline).foregroundStyle(renewalColor(days))
                        }
                    }.padding(.vertical, 3)
                }
            }
            if shown.isEmpty && !loading {
                ContentUnavailableView("Nothing to renew", systemImage: "checkmark.circle", description: Text("Nothing ends in the next \(window) days."))
            }
        }
        .navigationTitle("Renewals")
        .refreshable { await store.refreshFleet() }
        .task { loading = true; await store.refreshFleet(); loading = false }
    }

    private func line(_ what: String, _ days: Int, _ date: String?) -> String {
        let day = String((date ?? "").prefix(10))
        if days < 0 { return "\(what) expired \(-days) days ago (\(day))" }
        if days == 0 { return "\(what) ends today (\(day))" }
        return "\(what) ends in \(days) days (\(day))"
    }
}

// MARK: - Archive vehicles

struct AdminArchivedVehiclesView: View {
    @Environment(AppStore.self) private var store
    @State private var archived: [Device]?
    @State private var error: String?
    @State private var busyID: String?

    var body: some View {
        List {
            Text("Archived vehicles are hidden from the lists and the map. Restore one to bring it back.")
                .font(.footnote).foregroundStyle(.secondary)
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(archived ?? []) { device in
                HStack {
                    VStack(alignment: .leading) {
                        Text(device.label).fontWeight(.semibold)
                        Text(device.deviceId).font(.caption.monospaced()).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if busyID == device.id { ProgressView() } else {
                        Button("Restore") { Task { await restore(device) } }.buttonStyle(.bordered)
                    }
                }
            }
            if let archived, archived.isEmpty { ContentUnavailableView("No archived vehicles", systemImage: "archivebox") }
        }
        .navigationTitle("Archive vehicles")
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        do { archived = try await store.api.request("devices", token: token, query: [URLQueryItem(name: "archived", value: "true")]); error = nil }
        catch { self.error = error.localizedDescription }
    }

    private func restore(_ device: Device) async {
        guard let token = store.vault.read() else { return }
        busyID = device.id; defer { busyID = nil }
        do {
            let _: DeviceArchiveResult = try await store.api.send("devices/\(device.id)/archived", method: "PUT", token: token, body: DeviceArchiveWrite(archived: false))
            archived?.removeAll { $0.id == device.id }
            await store.refreshFleet()
        } catch { self.error = error.localizedDescription }
    }
}

// MARK: - Trackers needing attention

struct AdminAttentionView: View {
    @Environment(AppStore.self) private var store
    private struct Issue: Decodable { let kind: String; let detail: String? }
    private struct Item: Decodable, Identifiable {
        let deviceId: String; let name: String?; let issues: [Issue]
        var id: String { deviceId }
        enum CodingKeys: String, CodingKey { case deviceId = "device_id", name, issues }
    }
    @State private var items: [Item]?
    @State private var error: String?

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(items ?? []) { item in
                VStack(alignment: .leading, spacing: 4) {
                    Text(item.name?.isEmpty == false ? item.name! : item.deviceId).fontWeight(.semibold)
                    ForEach(item.issues.indices, id: \.self) { i in
                        Label([title(item.issues[i].kind), item.issues[i].detail].compactMap { $0 }.joined(separator: " · "), systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline).foregroundStyle(.orange)
                    }
                }.padding(.vertical, 3)
            }
            if let items, items.isEmpty { ContentUnavailableView("All trackers healthy", systemImage: "checkmark.seal") }
        }
        .navigationTitle("Needs attention")
        .task { await load() }
        .refreshable { await load() }
    }

    private func title(_ kind: String) -> String {
        switch kind {
        case "ignition_wire": "Ignition wire"
        case "battery": "Battery"
        case "sim": "SIM"
        default: kind.replacingOccurrences(of: "_", with: " ").capitalized
        }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        do { items = try await store.api.request("trackers/attention", token: token); error = nil }
        catch { self.error = error.localizedDescription }
    }
}

// MARK: - App crashes

struct AdminCrashesView: View {
    @Environment(AppStore.self) private var store
    private struct Crash: Decodable, Identifiable {
        let fingerprint: String; let count: Int?; let firstAt: String?; let lastAt: String?
        let error: String; let trace: String?; let screen: String?
        let appVersion: String?; let androidVersion: String?; let deviceModel: String?
        var id: String { fingerprint }
        enum CodingKeys: String, CodingKey {
            case fingerprint, count, error, trace, screen
            case firstAt = "first_at", lastAt = "last_at", appVersion = "app_version", androidVersion = "android_version", deviceModel = "device_model"
        }
    }
    @State private var crashes: [Crash]?
    @State private var error: String?

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(crashes ?? []) { crash in
                NavigationLink {
                    List {
                        Section("Error") { Text(crash.error).font(.callout.monospaced()) }
                        Section("Where") {
                            LabeledContent("Occurrences", value: "\(crash.count ?? 1)")
                            if let screen = crash.screen { LabeledContent("Screen", value: screen) }
                            LabeledContent("App version", value: crash.appVersion ?? "—")
                            LabeledContent("OS version", value: crash.androidVersion ?? "—")
                            LabeledContent("Device", value: crash.deviceModel ?? "—")
                            LabeledContent("First", value: crash.firstAt ?? "—")
                            LabeledContent("Last", value: crash.lastAt ?? "—")
                        }
                        if let trace = crash.trace { Section("Trace") { Text(trace).font(.caption2.monospaced()).textSelection(.enabled) } }
                    }.navigationTitle("Crash")
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(crash.error).lineLimit(2).fontWeight(.medium)
                        Text("×\(crash.count ?? 1) · \(crash.appVersion ?? "") · \(crash.deviceModel ?? "")").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            if let crashes, crashes.isEmpty { ContentUnavailableView("No crashes reported", systemImage: "checkmark.shield") }
        }
        .navigationTitle("App crashes")
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        do { crashes = try await store.api.request("crashes", token: token); error = nil }
        catch { self.error = error.localizedDescription }
    }
}

// MARK: - System health

struct AdminSystemHealthView: View {
    @Environment(AppStore.self) private var store
    private struct Health: Decodable {
        let dbBytes: Int64?; let lastFixAt: String?; let fixesLastHour: Int?
        let trackersReporting: Int?; let trackersKnown: Int?; let totalFixes: Int64?
        let backupAt: String?; let backupBytes: Int64?; let backupCount: Int?
        let errorsThisWeek: Int?; let uptimeSeconds: Int64?
        let maintenanceAt: String?; let maintenanceBackupOk: Bool?
        enum CodingKeys: String, CodingKey {
            case dbBytes = "db_bytes", lastFixAt = "last_fix_at", fixesLastHour = "fixes_last_hour"
            case trackersReporting = "trackers_reporting", trackersKnown = "trackers_known", totalFixes = "total_fixes"
            case backupAt = "backup_at", backupBytes = "backup_bytes", backupCount = "backup_count"
            case errorsThisWeek = "errors_this_week", uptimeSeconds = "uptime_seconds"
            case maintenanceAt = "maintenance_at", maintenanceBackupOk = "maintenance_backup_ok"
        }
    }
    @State private var health: Health?
    @State private var error: String?

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            if let h = health {
                Section("Trackers") {
                    LabeledContent("Reporting now", value: "\(h.trackersReporting ?? 0) of \(h.trackersKnown ?? 0)")
                    LabeledContent("Positions, last hour", value: "\(h.fixesLastHour ?? 0)")
                    LabeledContent("Last position", value: h.lastFixAt ?? "—")
                    LabeledContent("Total positions", value: (h.totalFixes ?? 0).formatted())
                }
                Section("Database and backups") {
                    LabeledContent("Database size", value: bytes(h.dbBytes))
                    LabeledContent("Last backup", value: h.backupAt ?? backupFallback(h))
                    LabeledContent("Backup size", value: bytes(h.backupBytes))
                    LabeledContent("Backups kept", value: "\(h.backupCount ?? 0)")
                }
                Section("Server") {
                    LabeledContent("Errors this week", value: h.errorsThisWeek.map(String.init) ?? "—")
                    LabeledContent("Uptime", value: uptime(h.uptimeSeconds))
                }
            } else if error == nil { ProgressView() }
        }
        .navigationTitle("System health")
        .task { await load() }
        .refreshable { await load() }
    }

    private func bytes(_ value: Int64?) -> String {
        guard let value else { return "—" }
        return ByteCountFormatter.string(fromByteCount: value, countStyle: .file)
    }
    private func uptime(_ seconds: Int64?) -> String {
        guard let seconds else { return "—" }
        let d = seconds / 86400, h = (seconds % 86400) / 3600
        return d > 0 ? "\(d) d \(h) h" : "\(h) h \((seconds % 3600) / 60) min"
    }
    private func backupFallback(_ h: Health) -> String {
        guard let at = h.maintenanceAt else { return "—" }
        return (h.maintenanceBackupOk == false ? "Backup failed · " : "Backup completed · ") + at
    }
    private func load() async {
        guard let token = store.vault.read() else { return }
        do { health = try await store.api.request("system/health", token: token); error = nil }
        catch { self.error = error.localizedDescription }
    }
}
