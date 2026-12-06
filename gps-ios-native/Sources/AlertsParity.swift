import SwiftUI

struct NativeAlert: Decodable, Identifiable {
    let id: Int
    let deviceId: String
    let kind: String
    let occurredAt: String
    let recordedAt: String?
    let latitude: Double?
    let longitude: Double?
    let speedKmh: Int?
    let fromKmh: Int?
    let limitKmh: Int?
    let geofenceName: String?
    enum CodingKeys: String, CodingKey {
        case id, kind, latitude, longitude
        case deviceId = "device_id", occurredAt = "occurred_at", recordedAt = "recorded_at"
        case speedKmh = "speed_kmh", fromKmh = "from_kmh", limitKmh = "limit_kmh", geofenceName = "geofence_name"
    }
}
struct NativeAlertPage: Decodable {
    let page: Int
    let size: Int
    let total: Int
    let pages: Int
    let entries: [NativeAlert]
}
struct NativeAlertUnread: Decodable { let unread: Int; let seenId: Int; enum CodingKeys: String, CodingKey { case unread; case seenId = "seen_id" } }
struct NativeAlertSeenBody: Encodable { let seen_id: Int }

struct NativeAlertsView: View {
    @Environment(AppStore.self) private var store
    @State private var entries: [NativeAlert] = []
    @State private var selectedKind = "all"
    @State private var selectedDevice = "all"
    @State private var day = Calendar.current.startOfDay(for: .now)
    @State private var unread: NativeAlertUnread?
    @State private var page = 1
    @State private var total = 0
    @State private var pages = 1
    @State private var loading = false
    @State private var loadingMore = false
    @State private var error: String?
    @State private var selectedAlert: NativeAlert?
    @AppStorage("gps.ios.alertsEnabled") private var alertsEnabled = true
    @AppStorage("gps.ios.alert.motion") private var motionEnabled = true
    @AppStorage("gps.ios.alert.ignition") private var ignitionEnabled = true
    @AppStorage("gps.ios.alert.overspeed") private var overspeedEnabled = true
    @AppStorage("gps.ios.alert.harsh") private var harshEnabled = true
    @AppStorage("gps.ios.alert.geofence") private var geofenceEnabled = true
    @AppStorage("gps.ios.alert.power") private var powerEnabled = true
    private let pageSize = 50

    private let kindOptions: [(String, String)] = [
        ("all", "All"), ("motion", "Start / stop"), ("ignition", "Ignition"),
        ("overspeed", "Overspeed"), ("harsh", "Harsh driving"), ("geofence", "Geofence"), ("power", "Tracker alarms")
    ]

    var body: some View {
        List {
            Section("Alert preferences") {
                Toggle("Vehicle alerts", isOn: $alertsEnabled)
                Toggle("Start / stop", isOn: $motionEnabled).disabled(!alertsEnabled)
                Toggle("Ignition and idling", isOn: $ignitionEnabled).disabled(!alertsEnabled)
                Toggle("Overspeed", isOn: $overspeedEnabled).disabled(!alertsEnabled || store.user?.canUseDriving != true)
                Toggle("Harsh driving", isOn: $harshEnabled).disabled(!alertsEnabled || store.user?.canUseDriving != true)
                Toggle("Geofence crossings", isOn: $geofenceEnabled).disabled(!alertsEnabled || store.user?.canUseGeofences != true)
                Toggle("Tracker alarms", isOn: $powerEnabled).disabled(!alertsEnabled)
            }
            Section {
                if let unread {
                    HStack {
                        Label("\(unread.unread) unread", systemImage: "bell.badge")
                        Spacer()
                        if store.canMutate {
                            Button("Mark all read") { Task { await markSeen() } }
                                .disabled(unread.unread == 0)
                        }
                    }
                }
                Picker("Kind", selection: $selectedKind) {
                    ForEach(kindOptions.filter { allowed($0.0) }, id: \.0) { option in
                        Text(option.1).tag(option.0)
                    }
                }
                Picker("Vehicle", selection: $selectedDevice) {
                    Text("All vehicles").tag("all")
                    ForEach(store.devices) { device in Text(device.label).tag(device.id) }
                }
                DatePicker("Alert date", selection: $day, displayedComponents: .date)
                HStack {
                    Button("Today") { day = Calendar.current.startOfDay(for: .now) }
                    Spacer()
                    Text("\(total) alerts").font(.caption).foregroundStyle(.secondary)
                }
            } header: { Text("Filters") }

            if let error {
                Section { Text(error).foregroundStyle(.red); Button("Retry") { Task { await load(reset: true) } } }
            }
            if loading && entries.isEmpty { Section { ProgressView("Loading alerts…") } }
            if !loading && entries.isEmpty && error == nil {
                ContentUnavailableView("No alerts", systemImage: "bell", description: Text("No alerts match this date and filter."))
            }
            ForEach(entries) { alert in
                Button { selectedAlert = alert } label: {
                    VStack(alignment: .leading, spacing: 5) {
                        HStack {
                            Text(title(for: alert)).fontWeight(.semibold).foregroundStyle(.primary)
                            Spacer()
                            if alert.id > (unread?.seenId ?? Int.max) {
                                Circle().fill(Color.accentColor).frame(width: 7, height: 7)
                            }
                        }
                        Text(store.devices.first(where: { $0.id == alert.deviceId })?.label ?? alert.deviceId)
                            .font(.caption.monospaced()).foregroundStyle(.secondary)
                        Text(detail(for: alert)).font(.subheadline).foregroundStyle(.primary)
                        Text(alert.occurredAt).font(.caption2).foregroundStyle(.secondary)
                        if let recorded = alert.recordedAt, isLate(alert.occurredAt, recorded) {
                            Text("Received late · tracker uploaded after reconnecting")
                                .font(.caption2).foregroundStyle(.orange)
                        }
                    }.padding(.vertical, 4)
                }.buttonStyle(.plain)
            }
            if page < pages {
                Section {
                    Button {
                        Task { await load(reset: false) }
                    } label: {
                        HStack {
                            Spacer()
                            if loadingMore { ProgressView() } else { Text("Load more · page \(page + 1) of \(pages)") }
                            Spacer()
                        }
                    }.disabled(loadingMore)
                }
            }
        }
        .navigationTitle("Notifications")
        .task { await load(reset: true); await loadUnread() }
        .refreshable { await load(reset: true); await loadUnread() }
        .onChange(of: selectedKind) { _, _ in Task { await load(reset: true) } }
        .onChange(of: selectedDevice) { _, _ in Task { await load(reset: true) } }
        .onChange(of: day) { _, _ in Task { await load(reset: true) } }
        .sheet(item: $selectedAlert) { alert in
            NavigationStack {
                List {
                    LabeledContent("Event", value: title(for: alert))
                    LabeledContent("Vehicle", value: store.devices.first(where: { $0.id == alert.deviceId })?.label ?? alert.deviceId)
                    LabeledContent("Occurred", value: alert.occurredAt)
                    if let speed = alert.speedKmh { LabeledContent("Speed", value: "\(speed) km/h") }
                    if let from = alert.fromKmh { LabeledContent("Previous speed", value: "\(from) km/h") }
                    if let limit = alert.limitKmh { LabeledContent("Speed limit", value: "\(limit) km/h") }
                    if let fence = alert.geofenceName { LabeledContent("Geofence", value: fence) }
                    if let lat = alert.latitude, let lng = alert.longitude {
                        LabeledContent("Coordinates", value: String(format: "%.5f, %.5f", lat, lng))
                        Link("Open in Maps", destination: URL(string: "http://maps.apple.com/?ll=\(lat),\(lng)")!)
                    }
                }
                .navigationTitle("Alert details")
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { selectedAlert = nil } } }
            }
            .presentationDetents([.medium, .large])
        }
    }

    private func allowed(_ key: String) -> Bool {
        switch key {
        case "geofence": return store.user?.canUseGeofences == true
        case "overspeed", "harsh": return store.user?.canUseDriving == true
        default: return true
        }
    }

    private func title(for alert: NativeAlert) -> String {
        switch alert.kind {
        case "moving": return "Vehicle started moving"
        case "stopped": return "Vehicle stopped"
        case "ignition_on": return "Ignition turned on"
        case "ignition_off": return "Ignition turned off"
        case "idle": return "Engine idling"
        case "geofence_enter": return "Entered geofence"
        case "geofence_exit": return "Exited geofence"
        case "overspeed": return "Overspeed detected"
        case "harsh_braking": return "Harsh braking"
        case "harsh_acceleration": return "Harsh acceleration"
        case "power_cut": return "Tracker power disconnected"
        case "sos": return "SOS alarm"
        case "tamper": return "Tracker tamper alarm"
        case "low_battery": return "Tracker battery low"
        case "anti_theft": return "Anti-theft alert"
        default: return alert.kind.replacingOccurrences(of: "_", with: " ").capitalized
        }
    }

    private func detail(for alert: NativeAlert) -> String {
        if alert.kind == "overspeed", let speed = alert.speedKmh, let limit = alert.limitKmh {
            return "Recorded at \(speed) km/h · limit \(limit) km/h"
        }
        if let fence = alert.geofenceName { return fence }
        if let speed = alert.speedKmh { return "\(speed) km/h" }
        return alert.deviceId
    }

    private func isLate(_ occurred: String, _ recorded: String) -> Bool {
        let iso = ISO8601DateFormatter()
        guard let a = iso.date(from: occurred), let b = iso.date(from: recorded) else { return false }
        return b.timeIntervalSince(a) >= 300
    }

    private func queryItems(page pageNumber: Int) -> [URLQueryItem] {
        let iso = ISO8601DateFormatter()
        let start = Calendar.current.startOfDay(for: day)
        let end = Calendar.current.date(byAdding: .day, value: 1, to: start) ?? start
        var items = [
            URLQueryItem(name: "page", value: String(pageNumber)),
            URLQueryItem(name: "size", value: String(pageSize)),
            URLQueryItem(name: "since", value: iso.string(from: start)),
            URLQueryItem(name: "until", value: iso.string(from: end))
        ]
        let kinds: [String]
        switch selectedKind {
        case "motion": kinds = ["moving", "stopped"]
        case "ignition": kinds = ["ignition_on", "ignition_off", "idle"]
        case "geofence": kinds = ["geofence_enter", "geofence_exit"]
        case "harsh": kinds = ["harsh_braking", "harsh_acceleration"]
        case "power": kinds = ["power_cut", "sos", "tamper", "low_battery", "anti_theft"]
        case "overspeed": kinds = ["overspeed"]
        default: kinds = []
        }
        items += kinds.map { URLQueryItem(name: "kind", value: $0) }
        if selectedDevice != "all" { items.append(URLQueryItem(name: "device_id", value: selectedDevice)) }
        return items
    }

    private func load(reset: Bool) async {
        guard let token = store.vault.read() else { return }
        if reset { loading = true; page = 1; entries = []; error = nil }
        else { loadingMore = true }
        defer { loading = false; loadingMore = false }
        do {
            let result: NativeAlertPage = try await store.api.request("alerts", token: token, query: queryItems(page: reset ? 1 : page + 1))
            if reset { entries = result.entries }
            else {
                let existing = Set(entries.map(\.id))
                entries += result.entries.filter { !existing.contains($0.id) }
            }
            page = result.page; total = result.total; pages = max(result.pages, 1)
            if reset, store.canMutate, selectedKind == "all", selectedDevice == "all", let newest = entries.first {
                let _: NativeAlertUnread = try await store.api.send("alerts/seen", method: "PUT", token: token, body: NativeAlertSeenBody(seen_id: newest.id))
                await loadUnread()
            }
        } catch { self.error = error.localizedDescription }
    }

    private func loadUnread() async {
        guard let token = store.vault.read() else { return }
        unread = try? await store.api.request("alerts/unread", token: token)
    }

    private func markSeen() async {
        guard let token = store.vault.read(), let newest = entries.first else { return }
        do {
            unread = try await store.api.send("alerts/seen", method: "PUT", token: token, body: NativeAlertSeenBody(seen_id: newest.id))
        } catch let requestError { error = requestError.localizedDescription }
    }
}
