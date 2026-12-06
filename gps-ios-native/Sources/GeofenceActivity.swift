import SwiftUI

struct NativeGeofenceEvent: Decodable, Identifiable {
    let id: Int
    let geofenceId: Int
    let geofenceName: String
    let deviceId: String
    let kind: String
    let latitude: Double
    let longitude: Double
    let occurredAt: String
    let alerted: Bool
    enum CodingKeys: String, CodingKey {
        case id, kind, latitude, longitude, alerted
        case geofenceId = "geofence_id", geofenceName = "geofence_name"
        case deviceId = "device_id", occurredAt = "occurred_at"
    }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(Int.self, forKey: .id)
        geofenceId = try values.decode(Int.self, forKey: .geofenceId)
        geofenceName = try values.decode(String.self, forKey: .geofenceName)
        deviceId = try values.decode(String.self, forKey: .deviceId)
        kind = try values.decode(String.self, forKey: .kind)
        latitude = try values.decode(Double.self, forKey: .latitude)
        longitude = try values.decode(Double.self, forKey: .longitude)
        occurredAt = try values.decode(String.self, forKey: .occurredAt)
        alerted = try values.decodeIfPresent(Bool.self, forKey: .alerted) ?? false
    }
}
struct NativeGeofenceReport: Decodable {
    let since: String
    let until: String
    let totals: NativeGeofenceTotals
    let geofences: [NativeGeofenceReportRow]
    let truncated: Bool
}
struct NativeGeofenceTotals: Decodable {
    let geofences: Int
    let entries: Int
    let exits: Int
    let alerts: Int
    let vehicles: Int
    let timeInsideMinutes: Double
    let timeOutsideMinutes: Double
    enum CodingKeys: String, CodingKey {
        case geofences, entries, exits, alerts, vehicles
        case timeInsideMinutes = "time_inside_minutes", timeOutsideMinutes = "time_outside_minutes"
    }
}
struct NativeGeofenceReportRow: Decodable, Identifiable {
    let geofenceId: Int
    let name: String
    let entries: Int
    let exits: Int
    let alerts: Int
    let timeInsideMinutes: Double
    let timeOutsideMinutes: Double
    let lastEventAt: String?
    var id: Int { geofenceId }
    enum CodingKeys: String, CodingKey {
        case name, entries, exits, alerts
        case geofenceId = "geofence_id", timeInsideMinutes = "time_inside_minutes"
        case timeOutsideMinutes = "time_outside_minutes", lastEventAt = "last_event_at"
    }
}

struct NativeGeofenceActivityView: View {
    @Environment(AppStore.self) private var store
    @State private var events: [NativeGeofenceEvent] = []
    @State private var report: NativeGeofenceReport?
    @State private var since = Calendar.current.date(byAdding: .day, value: -7, to: .now) ?? .now
    @State private var until = Date.now
    @State private var deviceID = "all"
    @State private var tab = "events"
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        List {
            Section("Period and vehicle") {
                DatePicker("From", selection: $since, displayedComponents: [.date])
                DatePicker("To", selection: $until, in: since..., displayedComponents: [.date])
                Picker("Vehicle", selection: $deviceID) {
                    Text("All vehicles").tag("all")
                    ForEach(store.devices) { Text($0.label).tag($0.id) }
                }
                Picker("View", selection: $tab) {
                    Text("Crossings").tag("events")
                    Text("Summary").tag("summary")
                }.pickerStyle(.segmented)
                Button("Refresh activity") { Task { await load() } }.disabled(loading)
            }
            if let error { Text(error).foregroundStyle(.red) }
            if tab == "summary", let report {
                Section("Summary") {
                    LabeledContent("Geofences", value: String(report.totals.geofences))
                    LabeledContent("Entries / exits", value: "\(report.totals.entries) / \(report.totals.exits)")
                    LabeledContent("Alerts", value: String(report.totals.alerts))
                    LabeledContent("Vehicles", value: String(report.totals.vehicles))
                    LabeledContent("Time inside", value: duration(report.totals.timeInsideMinutes))
                }
                Section("By geofence") {
                    ForEach(report.geofences) { row in
                        VStack(alignment: .leading, spacing: 3) {
                            Text(row.name).fontWeight(.semibold)
                            Text("\(row.entries) entries · \(row.exits) exits · \(row.alerts) alerts")
                                .font(.caption).foregroundStyle(.secondary)
                            Text("Inside \(duration(row.timeInsideMinutes)) · Outside \(duration(row.timeOutsideMinutes))")
                                .font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                if report.truncated { Text("The report is limited to the newest crossings in this period.").font(.caption).foregroundStyle(.orange) }
            } else if tab == "events" {
                ForEach(events) { event in
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(event.geofenceName) · \(event.kind.replacingOccurrences(of: "_", with: " ").capitalized)")
                            .fontWeight(.semibold)
                        Text(store.devices.first(where: { $0.id == event.deviceId })?.label ?? event.deviceId)
                            .font(.caption).foregroundStyle(.secondary)
                        Text(event.occurredAt).font(.caption2).foregroundStyle(.secondary)
                        HStack {
                            Text(String(format: "%.5f, %.5f", event.latitude, event.longitude)).font(.caption.monospaced())
                            Spacer()
                            if event.alerted { Text("Alerted").font(.caption2).foregroundStyle(.orange) }
                            Link("Map", destination: URL(string: "http://maps.apple.com/?ll=\(event.latitude),\(event.longitude)")!)
                        }
                    }.padding(.vertical, 4)
                }
                if events.isEmpty && !loading { ContentUnavailableView("No crossings", systemImage: "arrow.left.arrow.right") }
            }
            if loading { ProgressView() }
        }
        .navigationTitle("Geofence activity")
        .task { await load() }
        .refreshable { await load() }
        .onChange(of: tab) { _, _ in Task { await load() } }
    }

    private func duration(_ minutes: Double) -> String {
        let value = max(0, Int(minutes))
        return value >= 60 ? "\(value / 60)h \(value % 60)m" : "\(value)m"
    }
    private func load() async {
        guard store.user?.canUseGeofences == true, let token = store.vault.read() else { return }
        loading = true; error = nil; defer { loading = false }
        let iso = ISO8601DateFormatter()
        let from = Calendar.current.startOfDay(for: since)
        let to = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: until)) ?? until
        var query = [
            URLQueryItem(name: "since", value: iso.string(from: from)),
            URLQueryItem(name: "until", value: iso.string(from: to))
        ]
        if deviceID != "all" { query.append(.init(name: "device_id", value: deviceID)) }
        do {
            if tab == "events" {
                query.append(.init(name: "limit", value: "200"))
                events = try await store.api.request("geofences/events", token: token, query: query)
            } else {
                report = try await store.api.request("geofences/report", token: token, query: query)
            }
        } catch { self.error = error.localizedDescription }
    }
}
