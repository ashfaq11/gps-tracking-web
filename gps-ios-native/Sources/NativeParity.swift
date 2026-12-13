import Foundation
import SwiftUI
import MapKit
import Observation
import UIKit

// MARK: - Flexible API payloads

indirect enum APIValue: Decodable, Identifiable {
    case object([String: APIValue])
    case array([APIValue])
    case string(String)
    case number(Double)
    case bool(Bool)
    case null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if try c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([String: APIValue].self) { self = .object(v) }
        else if let v = try? c.decode([APIValue].self) { self = .array(v) }
        else { self = .null }
    }

    var id: String { String(describing: self) }
    var rows: [APIValue] { if case .array(let values) = self { values } else { [self] } }
    var fields: [(String, APIValue)] {
        guard case .object(let value) = self else { return [] }
        return value.sorted { $0.key < $1.key }
    }
    var display: String {
        switch self {
        case .object(let values): return values.map { "\($0.key): \($0.value.display)" }.joined(separator: " · ")
        case .array(let values): return values.map(\.display).joined(separator: ", ")
        case .string(let value): return value
        case .number(let value): return value.formatted()
        case .bool(let value): return value ? "Yes" : "No"
        case .null: return "—"
        }
    }
    subscript(_ key: String) -> APIValue? {
        guard case .object(let values) = self else { return nil }
        return values[key]
    }
}

struct NativeResource: Identifiable {
    let id: String
    let title: String
    let endpoint: String
    let adminOnly: Bool
    var subtitle: String
}

enum NativeResources {
    static let customer: [NativeResource] = [
        .init(id: "announcements", title: "Announcements", endpoint: "announcements", adminOnly: false, subtitle: "Service notices and fleet updates"),
        .init(id: "support", title: "Support tickets", endpoint: "support/tickets", adminOnly: false, subtitle: "Support conversations"),
        .init(id: "shop-products", title: "Tracker shop", endpoint: "shop/products", adminOnly: false, subtitle: "Available tracker products"),
        .init(id: "shop-orders", title: "My orders", endpoint: "shop/orders", adminOnly: false, subtitle: "Order status and delivery tracking"),
        .init(id: "anti-theft", title: "Anti-theft", endpoint: "anti-theft", adminOnly: false, subtitle: "Vehicles protected by anti-theft mode"),
        .init(id: "speed-limits", title: "Speed limits", endpoint: "alerts/speed-limits", adminOnly: false, subtitle: "Configured overspeed thresholds")
    ]
    static let admin: [NativeResource] = [
        .init(id: "tracker-allowlist", title: "Tracker allowlist", endpoint: "trackers/allowlist", adminOnly: true, subtitle: "Approved tracker IMEIs"),
        .init(id: "tracker-attempts", title: "Tracker attempts", endpoint: "trackers/attempts", adminOnly: true, subtitle: "Unknown tracker login attempts"),
        .init(id: "tracker-attention", title: "Tracker attention", endpoint: "trackers/attention", adminOnly: true, subtitle: "Battery, SIM and ignition issues"),
        .init(id: "tracker-intervals", title: "Tracker intervals", endpoint: "tracker-intervals", adminOnly: true, subtitle: "Reported and pending tracker intervals"),
        .init(id: "system-health", title: "System health", endpoint: "system/health", adminOnly: true, subtitle: "API, database, gateway and backup health"),
        .init(id: "system-usage", title: "Account usage", endpoint: "system/usage", adminOnly: true, subtitle: "Daily API requests by account"),
        .init(id: "system-slow", title: "Slow API routes", endpoint: "system/slow", adminOnly: true, subtitle: "Latency and error diagnostics"),
        .init(id: "audit", title: "Audit log", endpoint: "audit/events", adminOnly: true, subtitle: "Sign-ins and administrative changes"),
        .init(id: "engine-audit", title: "Engine command audit", endpoint: "audit/engine", adminOnly: true, subtitle: "Engine cut-off command history"),
        .init(id: "crashes", title: "App crashes", endpoint: "crashes", adminOnly: true, subtitle: "Crash fingerprints and device details"),
        .init(id: "logs", title: "Server logs", endpoint: "logs", adminOnly: true, subtitle: "Weekly API and gateway log files"),
        .init(id: "orders-admin", title: "All orders", endpoint: "shop/orders", adminOnly: true, subtitle: "Customer tracker orders"),
        .init(id: "products-admin", title: "Manage products", endpoint: "shop/products", adminOnly: true, subtitle: "Product catalog"),
        .init(id: "announcements-admin", title: "Manage announcements", endpoint: "announcements/all", adminOnly: true, subtitle: "Create and review notices")
    ]
}

// MARK: - Live WebSocket

@MainActor @Observable
final class LiveFixStore {
    private(set) var latest: [String: Fix] = [:]
    private(set) var connected = false
    private(set) var lastMessageAt: Date?
    private var task: URLSessionWebSocketTask?
    private var reconnectTask: Task<Void, Never>?
    private var receiveTask: Task<Void, Never>?
    private var backoff: UInt64 = 1_000_000_000
    private var token: String?
    private let session: URLSession
    var onUnauthorized: (() -> Void)?
    var onUpdate: (() -> Void)?

    init(session: URLSession = .shared) { self.session = session }

    func start(baseURL: URL, token: String) {
        guard self.token != token || task == nil else { return }
        stop()
        self.token = token
        connect(baseURL: baseURL, token: token)
    }

    func mergeSnapshot(_ fixes: [String: Fix]) {
        for (deviceID, fix) in fixes {
            if latest[deviceID].map({ $0.id <= fix.id }) ?? true { latest[deviceID] = fix }
        }
        if !fixes.isEmpty { lastMessageAt = .now; onUpdate?() }
    }

    func setFocus(_ deviceID: String?) async {
        guard let task else { return }
        let value: [String: Any] = ["focus": deviceID.map { $0 as Any } ?? NSNull()]
        guard let data = try? JSONSerialization.data(withJSONObject: value),
              let payload = String(data: data, encoding: .utf8) else { return }
        try? await task.send(.string(payload))
    }

    func stop() {
        reconnectTask?.cancel(); reconnectTask = nil
        receiveTask?.cancel(); receiveTask = nil
        task?.cancel(with: .goingAway, reason: nil); task = nil
        connected = false
        token = nil
    }

    private func connect(baseURL: URL, token: String) {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else { schedule(baseURL, token); return }
        components.scheme = components.scheme == "https" ? "wss" : "ws"
        components.path = "/api/v1/ws/live"
        components.queryItems = [URLQueryItem(name: "token", value: token)]
        guard let url = components.url else { schedule(baseURL, token); return }
        let socket = session.webSocketTask(with: url)
        task = socket
        socket.resume()
        connected = false
        backoff = 1_000_000_000
        receiveTask = Task { [weak self] in await self?.receiveLoop(socket, baseURL: baseURL, token: token) }
    }

    private func receiveLoop(_ socket: URLSessionWebSocketTask, baseURL: URL, token: String) async {
        do {
            while !Task.isCancelled {
                let message = try await socket.receive()
                let data: Data
                switch message {
                case .data(let value): data = value
                case .string(let value): data = Data(value.utf8)
                @unknown default: continue
                }
                if let fix = try? JSONDecoder().decode(Fix.self, from: data) {
                    latest[fix.deviceId] = fix
                    lastMessageAt = .now
                    connected = true
                    onUpdate?()
                }
            }
        } catch {
            connected = false
            if socket.closeCode.rawValue == 4401 {
                self.token = nil
                onUnauthorized?()
                return
            }
            if self.token == token { schedule(baseURL, token) }
        }
    }

    private func schedule(_ baseURL: URL, _ token: String) {
        guard reconnectTask == nil, self.token == token else { return }
        let delay = backoff
        backoff = min(backoff * 2, 30_000_000_000)
        reconnectTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: delay)
            guard !Task.isCancelled, let self, self.token == token else { return }
            self.reconnectTask = nil
            self.connect(baseURL: baseURL, token: token)
        }
    }
}

// MARK: - Native history and report suite

struct NativeHistoryView: View {
    @Environment(AppStore.self) private var store
    @State private var selectedID = ""
    @State private var since = Calendar.current.date(byAdding: .day, value: -1, to: .now) ?? .now
    @State private var until = Date.now
    @State private var fixes: [Fix] = []
    @State private var error: String?
    /// Set when the shown history is the copy saved on the phone (no connection).
    @State private var savedCopy = false
    @State private var loading = false
    @State private var selectedIndex = 0
    @State private var isPlaying = false
    @State private var playbackTask: Task<Void, Never>?
    @State private var mapPosition: MapCameraPosition = .automatic
    @State private var day = Date.now
    @State private var picking = false
    @State private var daySummary: APIValue?

    var body: some View {
        Form {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        Button { day = .now } label: { FilterChip(text: "Today", selected: IST.isToday(day)) }.buttonStyle(.plain)
                        Button { day = IST.calendar.date(byAdding: .day, value: -1, to: .now) ?? .now } label: { FilterChip(text: "Yesterday", selected: IST.isYesterday(day)) }.buttonStyle(.plain)
                        Button { picking = true } label: {
                            FilterChip(text: (IST.isToday(day) || IST.isYesterday(day)) ? "Date" : day.formatted(.dateTime.day().month(.abbreviated)),
                                       selected: !(IST.isToday(day) || IST.isYesterday(day)), icon: "calendar")
                        }.buttonStyle(.plain)
                        if store.devices.count > 1 {
                            Menu {
                                Picker("Vehicle", selection: $selectedID) { ForEach(store.devices) { Text($0.label).tag($0.id) } }
                            } label: { FilterChip(text: store.devices.first { $0.id == selectedID }?.label ?? "Vehicle", selected: true, icon: "car.side") }
                        }
                    }
                }
                if loading { ProgressView() }
                if let summary = daySummary {
                    Grid(horizontalSpacing: 8) {
                        GridRow {
                            KpiTile(title: "Distance", value: formatDistance(summary["distance_km"]?.double))
                            KpiTile(title: "Running", value: formatMinutes(summary["running_minutes"]?.double))
                            KpiTile(title: "Halts", value: summary["halt_count"]?.int.map(String.init) ?? "–")
                            KpiTile(title: "Top", value: summary["max_speed_kmh"]?.int.map { "\($0)" } ?? "–")
                        }
                    }
                }
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
            if savedCopy { Section { Text("No connection. Showing history saved on this phone.").foregroundStyle(.secondary) } }
            if !fixes.isEmpty {
                Section("Route playback · \(fixes.count) positions") {
                    Map(position: $mapPosition) {
                        if fixes.count > 1 {
                            // A thin dark outline under the speed-coloured runs, as web and Android draw it.
                            MapPolyline(coordinates: fixes.map { CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude) })
                                .stroke(SpeedBands.outline, style: StrokeStyle(lineWidth: 8, lineCap: .round, lineJoin: .round))
                            ForEach(SpeedBands.runs(fixes)) { run in
                                MapPolyline(coordinates: run.coordinates)
                                    .stroke(SpeedBands.colors[run.band], style: StrokeStyle(lineWidth: 6, lineCap: .round, lineJoin: .round))
                            }
                        }
                        if let first = fixes.first {
                            Marker("Start", coordinate: CLLocationCoordinate2D(latitude: first.latitude, longitude: first.longitude))
                                .tint(SpeedBands.startGreen)
                        }
                        if let last = fixes.last {
                            Marker("End", coordinate: CLLocationCoordinate2D(latitude: last.latitude, longitude: last.longitude))
                                .tint(SpeedBands.endRed)
                        }
                        if fixes.indices.contains(selectedIndex) {
                            let current = fixes[selectedIndex]
                            Annotation("Playback", coordinate: CLLocationCoordinate2D(latitude: current.latitude, longitude: current.longitude)) {
                                Image(systemName: "location.fill").font(.title2).foregroundStyle(.orange)
                            }
                        }
                    }
                    .overlay(alignment: .bottomLeading) { if fixes.count > 1 { SpeedLegendView() } }
                    .frame(height: 280)
                    Slider(value: Binding(
                        get: { Double(selectedIndex) },
                        set: { selectedIndex = Int($0) }
                    ), in: 0...Double(max(fixes.count - 1, 0)), step: 1)
                    HStack {
                        Button(isPlaying ? "Pause" : "Play") { togglePlayback() }
                        Spacer()
                        Text(fixes.indices.contains(selectedIndex) ? (fixes[selectedIndex].fixedAt ?? fixes[selectedIndex].receivedAt) : "")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    if fixes.indices.contains(selectedIndex) {
                        let fix = fixes[selectedIndex]
                        LabeledContent("Speed", value: "\(fix.speedKmh ?? 0) km/h")
                        LabeledContent("Coordinates", value: String(format: "%.5f, %.5f", fix.latitude, fix.longitude))
                        LabeledContent("Ignition", value: fix.ignition == true ? "On" : "Off / unknown")
                    }
                }
            }
        }
        .navigationTitle("History")
        .sheet(isPresented: $picking) {
            NavigationStack {
                DatePicker("Day", selection: $day, in: (Calendar.current.date(byAdding: .day, value: -90, to: .now) ?? .now)...Date.now, displayedComponents: .date)
                    .datePickerStyle(.graphical).padding()
                    .navigationTitle("Pick a day")
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { picking = false } } }
            }.presentationDetents([.medium])
        }
        .onChange(of: day) { _, _ in Task { await reloadDay() } }
        .onChange(of: selectedID) { _, _ in Task { await reloadDay() } }
        .task { if selectedID.isEmpty { selectedID = store.devices.first?.id ?? "" }; await reloadDay() }
        .onAppear {
            if selectedID.isEmpty { selectedID = store.devices.first?.id ?? "" }
            Task.detached(priority: .utility) { OfflineHistory.prune() }
        }
        .onDisappear { playbackTask?.cancel(); playbackTask = nil; isPlaying = false }
    }

    private func reloadDay() async {
        guard !selectedID.isEmpty else { return }
        let window = IST.dayWindow(day)
        since = window.since; until = window.until
        await load()
        guard let token = store.vault.read() else { return }
        let iso = ISO8601DateFormatter()
        let report: APIValue? = try? await store.api.request("stats/report", token: token, query: [
            .init(name: "since", value: iso.string(from: window.since)), .init(name: "until", value: iso.string(from: window.until))])
        if case .array(let rows)? = report?["devices"] {
            daySummary = rows.first { $0["device_id"]?.display == selectedID }
        } else { daySummary = nil }
    }

    private func togglePlayback() {
        if isPlaying {
            playbackTask?.cancel(); playbackTask = nil; isPlaying = false
            return
        }
        guard fixes.count > 1 else { return }
        if selectedIndex >= fixes.count - 1 { selectedIndex = 0 }
        isPlaying = true
        playbackTask = Task {
            while !Task.isCancelled && isPlaying && selectedIndex < fixes.count - 1 {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { break }
                selectedIndex = min(selectedIndex + 1, fixes.count - 1)
            }
            isPlaying = false
        }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        loading = true; error = nil
        defer { loading = false }
        let userID = store.user?.id
        let deviceID = selectedID
        do {
            let loaded = try await store.api.locations(token: token, deviceID: deviceID, since: since, until: until)
            show(loaded)
            savedCopy = false
            // Kept on the phone for 7 days, so this period still opens with no network.
            if let userID { Task.detached(priority: .utility) { OfflineHistory.save(loaded, user: userID, device: deviceID) } }
        } catch {
            let saved = userID.map { OfflineHistory.load(user: $0, device: deviceID, since: since, until: until) } ?? []
            if saved.isEmpty {
                self.error = error.localizedDescription
                savedCopy = false
            } else {
                show(saved)
                savedCopy = true
            }
        }
    }

    private func show(_ loaded: [Fix]) {
        fixes = loaded
        selectedIndex = 0
        isPlaying = false
        if let first = fixes.first {
            mapPosition = .region(MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: first.latitude, longitude: first.longitude), span: MKCoordinateSpan(latitudeDelta: 0.05, longitudeDelta: 0.05)))
        }
    }
}

struct NativeReportsView: View {
    @Environment(AppStore.self) private var store
    @State private var reportKind = "trip"
    @State private var since = Calendar.current.date(byAdding: .day, value: -1, to: .now) ?? .now
    @State private var until = Date.now
    @State private var result: APIValue?
    @State private var error: String?
    @State private var loading = false
    @State private var exporting = false
    @State private var exportURL: URL?
    @State private var pdfURL: URL?
    @State private var exportError: String?
    private let kinds = ["trip", "driving", "engine-hours", "trend", "geofence"]
    @State private var period: Int? = 0

    private func setPeriod(_ days: Int) {
        period = days
        let today = IST.dayWindow(.now)
        switch days {
        case 0: since = today.since; until = .now
        case 1: since = IST.calendar.date(byAdding: .day, value: -1, to: today.since) ?? today.since; until = today.since
        default: since = IST.calendar.date(byAdding: .day, value: -days, to: today.since) ?? today.since; until = .now
        }
        Task { await load() }
    }

    var body: some View {
        Form {
            Section("Report") {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach([("Today", 0), ("Yesterday", 1), ("7 days", 7), ("30 days", 30)], id: \.0) { title, days in
                            Button { setPeriod(days) } label: { FilterChip(text: title, selected: period == days) }.buttonStyle(.plain)
                        }
                    }
                }
                Picker("Type", selection: $reportKind) {
                    Text("Trips and halts").tag("trip")
                    Text("Driving score").tag("driving")
                    Text("Engine hours").tag("engine-hours")
                    Text("Weekly trends").tag("trend")
                    Text("Geofence activity").tag("geofence")
                }
                DatePicker("From", selection: $since, displayedComponents: [.date, .hourAndMinute])
                DatePicker("To", selection: $until, in: since..., displayedComponents: [.date, .hourAndMinute])
                Button { Task { await load() } } label: { if loading { ProgressView() } else { Text("Run report") } }
                    .disabled(loading)
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
            if let exportError { Section { Text(exportError).foregroundStyle(.red) } }
            if let result, reportKind == "trip" {
                TripReportSummary(result: result)
            } else if let result {
                Section("Results") {
                    ForEach(result.rows.indices, id: \.self) { index in
                        APIValueRow(value: result.rows[index], title: "Record \(index + 1)")
                    }
                    if result.rows.isEmpty { Text(result.display) }
                }
            }
        }
        .navigationTitle("Reports")
        .onChange(of: reportKind) { _, _ in exportURL = nil; pdfURL = nil; exportError = nil; result = nil }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Export PDF", systemImage: "doc.richtext") { Task { await exportPDF() } }
                        .disabled(result == nil || exporting)
                    Button("Export CSV", systemImage: "tablecells") { Task { await exportCSV() } }
                        .disabled(exporting || !["trip", "driving", "engine-hours"].contains(reportKind))
                    if let pdfURL { ShareLink(item: pdfURL) { Label("Share PDF", systemImage: "square.and.arrow.up") } }
                    if let exportURL { ShareLink(item: exportURL) { Label("Share CSV", systemImage: "square.and.arrow.up") } }
                } label: {
                    if exporting { ProgressView() } else { Image(systemName: "square.and.arrow.up") }
                }
            }
        }
    }

    private func exportCSV() async {
        guard let token = store.vault.read() else { return }
        let path: String
        switch reportKind {
        case "trip": path = "stats/report.csv"
        case "driving": path = "stats/driving.csv"
        case "engine-hours": path = "stats/engine-hours.csv"
        default: return
        }
        exporting = true; exportError = nil; defer { exporting = false }
        do {
            let iso = ISO8601DateFormatter()
            let query = [
                URLQueryItem(name: "since", value: iso.string(from: since)),
                URLQueryItem(name: "until", value: iso.string(from: until))
            ]
            let data = try await store.api.downloadCSV(path, token: token, query: query)
            let fileName = "gps-\(reportKind)-\(Int(Date.now.timeIntervalSince1970)).csv"
            let url = FileManager.default.temporaryDirectory.appending(path: fileName)
            try data.write(to: url, options: .atomic)
            exportURL = url
        } catch { exportError = error.localizedDescription }
    }

    private func exportPDF() async {
        guard let result else { return }
        exporting = true; exportError = nil; defer { exporting = false }
        do {
            let title = "GPS Tracking — " + reportKind.replacingOccurrences(of: "-", with: " ").capitalized
            let formatter = DateFormatter()
            formatter.dateStyle = .medium; formatter.timeStyle = .short
            let lines = [
                title,
                "Period: \(formatter.string(from: since)) – \(formatter.string(from: until))",
                "Generated: \(formatter.string(from: .now))",
                "",
                result.display
            ].flatMap { $0.components(separatedBy: .newlines) }
            let bounds = CGRect(x: 0, y: 0, width: 612, height: 792)
            let renderer = UIGraphicsPDFRenderer(bounds: bounds)
            let data = renderer.pdfData { context in
                let pageSize = 48
                for offset in stride(from: 0, to: max(lines.count, 1), by: pageSize) {
                    context.beginPage()
                    let pageLines = lines.dropFirst(offset).prefix(pageSize)
                    let text = pageLines.joined(separator: "\n")
                    let attributes: [NSAttributedString.Key: Any] = [
                        .font: UIFont.systemFont(ofSize: 10),
                        .foregroundColor: UIColor.label
                    ]
                    (text as NSString).draw(in: CGRect(x: 42, y: 42, width: 528, height: 708), withAttributes: attributes)
                }
            }
            let url = FileManager.default.temporaryDirectory.appending(path: "gps-\(reportKind)-\(Int(Date.now.timeIntervalSince1970)).pdf")
            try data.write(to: url, options: .atomic)
            pdfURL = url
        } catch { exportError = error.localizedDescription }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        loading = true; error = nil; result = nil
        defer { loading = false }
        let iso = ISO8601DateFormatter()
        let from = iso.string(from: since), to = iso.string(from: until)
        do {
            let path: String
            var query: [URLQueryItem] = []
            switch reportKind {
            case "trip": path = "stats/report"
            case "driving": path = "stats/driving"; query.append(.init(name: "speed_limit_kmh", value: "80"))
            case "engine-hours": path = "stats/engine-hours"
            case "trend": path = "stats/trend"; query.append(.init(name: "weeks", value: "8"))
            default: path = "geofences/report"
            }
            if reportKind != "trend" {
                query += [.init(name: "since", value: from), .init(name: "until", value: to)]
            }
            result = try await store.api.request(path, token: token, query: query)
        } catch { self.error = error.localizedDescription }
    }
}

struct APIValueRow: View {
    let value: APIValue
    var title: String
    var body: some View {
        if value.fields.isEmpty {
            LabeledContent(title, value: value.display)
        } else {
            DisclosureGroup(title) {
                ForEach(Array(value.fields.enumerated()), id: \.offset) { entry in
                    LabeledContent(entry.element.0.replacingOccurrences(of: "_", with: " ").capitalized, value: entry.element.1.display)
                }
            }
        }
    }
}

// MARK: - Feature directory

struct NativeFeatureDirectory: View {
    @Environment(AppStore.self) private var store
    let adminOnly: Bool
    var body: some View {
        List {
            ForEach(adminOnly ? NativeResources.admin : NativeResources.customer) { resource in
                NavigationLink {
                    NativeResourceView(resource: resource)
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(resource.title).fontWeight(.medium)
                        Text(resource.subtitle).font(.caption).foregroundStyle(.secondary)
                    }.padding(.vertical, 3)
                }
            }
        }
        .navigationTitle(adminOnly ? "Administration" : "Services")
    }
}

struct NativeResourceView: View {
    @Environment(AppStore.self) private var store
    let resource: NativeResource
    @State private var value: APIValue?
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        List {
            if loading { ProgressView("Loading…") }
            if let error { Text(error).foregroundStyle(.red) }
            if let value {
                ForEach(value.rows.indices, id: \.self) { index in
                    APIValueRow(value: value.rows[index], title: resource.title + " \(index + 1)")
                }
                if value.rows.isEmpty { ContentUnavailableView("No records", systemImage: "tray") }
                if resource.id == "system-health" {
                    LabeledContent("Last backup", value: backupSummary(value))
                }
            }
        }
        .navigationTitle(resource.title)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { Button { Task { await load() } } label: { Image(systemName: "arrow.clockwise") } } }
        .task { await load() }
        .refreshable { await load() }
    }

    private func backupSummary(_ value: APIValue) -> String {
        if let backup = value["backup_at"], backup.display != "—" {
            return backup.display
        }
        guard let maintenance = value["maintenance_at"], maintenance.display != "—" else { return "—" }
        let status: String
        switch value["maintenance_backup_ok"] {
        case .bool(true): status = "Backup completed"
        case .bool(false): status = "Backup failed"
        default: status = "Backup run"
        }
        return "\(status) · \(maintenance.display)"
    }

    private func load() async {
        guard !resource.adminOnly || store.user?.isAdmin == true, let token = store.vault.read() else { return }
        loading = true; error = nil
        defer { loading = false }
        do { value = try await store.api.request(resource.endpoint, token: token) }
        catch { self.error = error.localizedDescription }
    }
}

// MARK: - Native map provider settings

struct NativeMapSettingsView: View {
    @Environment(AppStore.self) private var store
    @State private var enabled: Set<String> = ["apple"]
    @State private var error: String?
    @State private var saving = false
    var body: some View {
        Form {
            Section("Native iOS map") {
                Label("Apple MapKit", systemImage: "map.fill")
                Text("iOS uses native Apple MapKit. Android-only Google Maps settings are not applied to this app.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section("Server map availability") {
                Toggle("MapLibre enabled on web", isOn: binding("maplibre"))
                Toggle("Leaflet enabled on web", isOn: binding("leaflet"))
                Text("These controls change shared web map availability only; they do not change the native iOS map.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if let error { Text(error).foregroundStyle(.red) }
            Button { Task { await save() } } label: { if saving { ProgressView() } else { Text("Save map settings") } }
        }
        .navigationTitle("Map settings")
        .task { await load() }
    }
    private func binding(_ key: String) -> Binding<Bool> {
        Binding(get: { enabled.contains(key) }, set: { if $0 { enabled.insert(key) } else { enabled.remove(key) } })
    }
    private func load() async {
        guard let token = store.vault.read() else { return }
        do {
            struct Settings: Decodable { let mapsEnabled: [String]; enum CodingKeys: String, CodingKey { case mapsEnabled = "maps_enabled" } }
            let settings: Settings = try await store.api.request("map-settings", token: token)
            enabled = Set(settings.mapsEnabled)
        } catch { self.error = error.localizedDescription }
    }
    private func save() async {
        guard let token = store.vault.read() else { return }
        saving = true; defer { saving = false }
        do {
            struct Body: Encodable { let maps_enabled: [String] }
            let _: APIValue = try await store.api.send("map-settings", method: "PUT", token: token, body: Body(maps_enabled: ["leaflet", "maplibre"].filter { enabled.contains($0) }))
        } catch { self.error = error.localizedDescription }
    }
}
