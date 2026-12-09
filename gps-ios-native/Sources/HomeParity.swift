import SwiftUI

// MARK: - Device status (mirrors android-native core/Status.kt)

enum DeviceStatus: CaseIterable, Hashable {
    case live, idle, stale, offline

    var title: String {
        switch self {
        case .live: "Online"
        case .idle: "Recently seen"
        case .stale: "Not updating"
        case .offline: "Offline"
        }
    }
    var color: Color {
        switch self {
        case .live: .green
        case .idle: .yellow
        case .stale: .orange
        case .offline: .gray
        }
    }
}

enum StatusClock {
    private static let fractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f
    }()
    private static let plain = ISO8601DateFormatter()

    /// The API sends UTC; a timestamp with no zone is read as UTC.
    static func parse(_ text: String?) -> Date? {
        guard var text, !text.isEmpty else { return nil }
        let hasZone = text.hasSuffix("Z") || text.range(of: #"[+-]\d{2}:?\d{2}$"#, options: .regularExpression) != nil
        if !hasZone { text += "Z" }
        return fractional.date(from: text) ?? plain.date(from: text)
    }

    static func status(_ lastSeen: String?, now: Date = .now) -> DeviceStatus {
        guard let seen = parse(lastSeen) else { return .offline }
        let minutes = now.timeIntervalSince(seen) / 60
        if minutes <= 5 { return .live }
        if minutes <= 60 { return .idle }
        if minutes <= 24 * 60 { return .stale }
        return .offline
    }

    static func ago(_ lastSeen: String?, now: Date = .now) -> String {
        guard let seen = parse(lastSeen) else { return "No data" }
        let seconds = max(0, Int(now.timeIntervalSince(seen)))
        if seconds < 60 { return "just now" }
        if seconds < 3600 { return "\(seconds / 60) min ago" }
        if seconds < 86400 { return "\(seconds / 3600) h ago" }
        return "\(seconds / 86400) d ago"
    }
}

struct StatusDot: View {
    let status: DeviceStatus
    var body: some View { Circle().fill(status.color).frame(width: 10, height: 10) }
}

struct IgnitionPill: View {
    let on: Bool?
    var body: some View {
        if let on {
            Text(on ? "Ignition on" : "Ignition off")
                .font(.caption2.weight(.semibold))
                .padding(.horizontal, 8).padding(.vertical, 3)
                .background((on ? Color.green : Color.gray).opacity(0.18), in: Capsule())
                .foregroundStyle(on ? Color.green : Color.secondary)
        }
    }
}

// MARK: - Tabs: Home, Vehicles, Live, History, More (as on Android)

struct MainTabView: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        TabView {
            DashboardView().tabItem { Label("Home", systemImage: "house") }
            FleetView().tabItem { Label("Vehicles", systemImage: "list.bullet") }
            LiveMapView().tabItem { Label("Live", systemImage: "location") }
            if store.user?.hasFeature("history") != false {
                NavigationStack { NativeHistoryView() }.tabItem { Label("History", systemImage: "clock.arrow.circlepath") }
            }
            MoreView().tabItem { Label("More", systemImage: "line.3.horizontal") }
        }
    }
}

// MARK: - Home

struct DashboardView: View {
    @Environment(AppStore.self) private var store
    @State private var statusFilter: DeviceStatus?
    @State private var showVehicles = false

    private func counts(now: Date) -> [DeviceStatus: Int] {
        Dictionary(grouping: store.devices, by: { StatusClock.status($0.lastSeen, now: now) }).mapValues(\.count)
    }

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 30)) { context in
                let statuses = counts(now: context.date)
                let newest = store.devices.compactMap { StatusClock.parse($0.lastSeen) }.max()
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if let user = store.user {
                            Text("Welcome, \(user.displayName)").font(.title2.weight(.semibold))
                        }
                        if let message = store.error, store.devices.isEmpty {
                            card {
                                Text(message).foregroundStyle(.red)
                                Button("Retry") { Task { await store.refreshFleet() } }.buttonStyle(.bordered)
                            }
                        } else if store.devices.isEmpty {
                            card("No devices yet") {
                                Text("No device has reported a position for this account yet.").foregroundStyle(.secondary)
                                if store.user?.hasFeature("shop") != false {
                                    NavigationLink("Don't have a tracker yet? Order one →") { NativeShopView() }
                                }
                            }
                        } else {
                            card {
                                HStack(spacing: 10) {
                                    kpi("Devices", "\(store.devices.count)", "\(statuses[.live] ?? 0) reporting now")
                                    kpi("Last update", newest.map { StatusClock.ago(ISO8601DateFormatter().string(from: $0), now: context.date) } ?? "—", nil)
                                }
                                HStack(spacing: 6) {
                                    ForEach(DeviceStatus.allCases, id: \.self) { status in
                                        Button { statusFilter = status; showVehicles = true } label: {
                                            VStack(spacing: 2) {
                                                HStack(spacing: 5) { StatusDot(status: status); Text("\(statuses[status] ?? 0)").font(.title3.weight(.semibold)) }
                                                Text(status.title).font(.caption2).foregroundStyle(.secondary).lineLimit(2).multilineTextAlignment(.center)
                                            }
                                            .frame(maxWidth: .infinity).padding(.vertical, 10)
                                            .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
                                        }.buttonStyle(.plain)
                                    }
                                }
                            }
                            card("Today") {
                                if let totals = store.report?.totals {
                                    HStack(spacing: 10) {
                                        kpi("Distance", String(format: "%.1f km", totals.distanceKm), nil)
                                        kpi("Halts", "\(totals.haltCount)", nil)
                                    }
                                } else { ProgressView() }
                                NavigationLink("All reports →") { NativeReportsView() }
                            }
                            card("Recently seen") {
                                ForEach(store.devices.prefix(6)) { device in
                                    NavigationLink { VehicleDetailView(device: device) } label: {
                                        HStack(spacing: 8) {
                                            StatusDot(status: StatusClock.status(device.lastSeen, now: context.date))
                                            VStack(alignment: .leading) {
                                                Text(device.label).fontWeight(.medium).lineLimit(1)
                                                Text(speedLine(device, now: context.date)).font(.caption).foregroundStyle(.secondary)
                                            }
                                            Spacer()
                                            IgnitionPill(on: store.live.latest[device.id]?.ignition ?? device.ignition)
                                        }.padding(.vertical, 4)
                                    }.buttonStyle(.plain)
                                }
                            }
                        }
                    }.padding(16)
                }
            }
            .navigationTitle("Home")
            .navigationDestination(isPresented: $showVehicles) { FleetView(initialStatus: statusFilter, embedded: true) }
            .refreshable { await store.refreshFleet(); await store.loadReport(days: 1) }
            .task { await store.refreshFleet(); await store.loadReport(days: 1) }
        }
    }

    private func speedLine(_ device: Device, now: Date) -> String {
        var parts = [StatusClock.ago(device.lastSeen, now: now)]
        if let speed = store.live.latest[device.id]?.speedKmh { parts.append("\(speed) km/h") }
        return parts.joined(separator: " · ")
    }

    private func kpi(_ title: String, _ value: String, _ hint: String?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.title3.weight(.semibold))
            if let hint { Text(hint).font(.caption2).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(12)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
    }

    private func card<Content: View>(_ title: String? = nil, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if let title { Text(title).font(.headline) }
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(14)
        .background(Color(.systemBackground), in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.primary.opacity(0.08)))
    }
}

// MARK: - Vehicles

struct FleetView: View {
    @Environment(AppStore.self) private var store
    @State private var query = ""
    @State private var statusFilter: DeviceStatus?
    @AppStorage("gps.ios.pinnedVehicles") private var pinnedRaw = ""
    var embedded = false

    init(initialStatus: DeviceStatus? = nil, embedded: Bool = false) {
        _statusFilter = State(initialValue: initialStatus)
        self.embedded = embedded
    }

    private var pinned: Set<String> { Set(pinnedRaw.split(separator: ",").map(String.init)) }
    private func togglePin(_ id: String) {
        var set = pinned
        if set.contains(id) { set.remove(id) } else { set.insert(id) }
        pinnedRaw = set.sorted().joined(separator: ",")
    }

    var body: some View {
        if embedded { content } else { NavigationStack { content } }
    }

    private var content: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            let shown = store.devices.filter { device in
                (query.isEmpty || device.label.localizedCaseInsensitiveContains(query) || device.deviceId.contains(query))
                    && (statusFilter == nil || StatusClock.status(device.lastSeen, now: context.date) == statusFilter)
            }.sorted { pinned.contains($0.id) && !pinned.contains($1.id) }
            List {
                if let statusFilter {
                    Button { self.statusFilter = nil } label: {
                        Label("\(statusFilter.title)  ✕", systemImage: "line.3.horizontal.decrease.circle.fill")
                    }
                }
                ForEach(shown) { device in
                    NavigationLink { VehicleDetailView(device: device) } label: { row(device, now: context.date) }
                        .swipeActions(edge: .leading) {
                            Button { togglePin(device.id) } label: { Label(pinned.contains(device.id) ? "Unpin" : "Pin", systemImage: "star") }.tint(.yellow)
                        }
                }
            }
            .overlay { if shown.isEmpty { ContentUnavailableView("No vehicles", systemImage: "car.side") } }
        }
        .navigationTitle("Vehicles")
        .searchable(text: $query, prompt: "Filter by name or device id…")
        .refreshable { await store.refreshFleet() }
        .task { await store.refreshFleet() }
    }

    private func row(_ device: Device, now: Date) -> some View {
        let fix = store.live.latest[device.id]
        return HStack(spacing: 12) {
            StatusDot(status: StatusClock.status(device.lastSeen, now: now))
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    if pinned.contains(device.id) { Image(systemName: "star.fill").font(.caption2).foregroundStyle(.yellow) }
                    Text(device.label).fontWeight(.semibold).lineLimit(1)
                }
                Text([StatusClock.ago(device.lastSeen, now: now), fix?.speedKmh.map { "\($0) km/h" }].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            IgnitionPill(on: fix?.ignition ?? device.ignition)
        }.padding(.vertical, 4)
    }
}

// MARK: - More (grouped like android-native MoreScreen)

struct MoreView: View {
    @Environment(AppStore.self) private var store
    @State private var confirmSignOut = false

    var body: some View {
        NavigationStack {
            List {
                if store.user?.canUseGeofences == true {
                    Section("Monitor") {
                        NavigationLink { NativeGeofenceManagerView() } label: { item("Geofences", "Draw zones, see who came and went") }
                        NavigationLink { NativeGeofenceActivityView() } label: { item("Geofence activity", "Who came and went") }
                    }
                }
                Section("Insights") {
                    NavigationLink { NativeReportsView() } label: { item("Reports", "Trips, halts, driving, engine hours, trend") }
                    NavigationLink { NativeAlertsView() } label: { item("Notifications", "Start/stop, ignition, overspeed and harsh-driving alerts") }
                    NavigationLink { NativeAskAIView() } label: { item("GPS AI", "Ask questions about your fleet") }
                }
                if store.user?.isAdmin == true && !store.isViewingAs {
                    Section("People & Sales") {
                        NavigationLink { NativeAdminUsersView() } label: { item("Users", "Accounts and vehicle access") }
                        NavigationLink { NativeCommerceAdminView() } label: { item("Orders", "Customer orders and products on sale") }
                        NavigationLink { AdminRenewalsView() } label: { item("Renewals", "Subscriptions and SIMs ending soon") }
                        NavigationLink { NativeTrackerIntervalsView() } label: { item("Tracker report rate", "How often trackers send positions") }
                    }
                    Section("Operations") {
                        NavigationLink { NativeTrackerAdminView() } label: { item("Trackers", "Approve trackers, auto-approve or hold") }
                        NavigationLink { AdminAttentionView() } label: { item("Trackers needing attention", "Ignition wire, battery and SIM problems") }
                        NavigationLink { AdminArchivedVehiclesView() } label: { item("Archive vehicles", "Hide sold or retired vehicles") }
                        NavigationLink { NativeCommerceAdminView() } label: { item("Announcements", "Notices every account sees as a banner") }
                    }
                    Section("Diagnostics") {
                        NavigationLink { AdminSystemHealthView() } label: { item("System health", "Trackers, database, backups and errors at a glance") }
                        NavigationLink { NativeAdminDiagnosticsView() } label: { item("Audit log and server logs", "Sign-ins, admin changes, errors") }
                        NavigationLink { AdminCrashesView() } label: { item("App crashes", "Errors the app crashed with") }
                    }
                }
                Section("Help and updates") {
                    if store.user?.hasFeature("shop") != false {
                        NavigationLink { NativeShopView() } label: { item("Order a tracker", "Buy a GPS tracker, cash on delivery") }
                        NavigationLink { NativeMyOrdersView() } label: { item("My orders", "Order status and delivery tracking") }
                    }
                    NavigationLink { NativeSupportView() } label: { item("Support", "Write to us about a problem or a question") }
                    Button { UserDefaults.standard.set(false, forKey: "gps.ios.onboardingCompleted") } label: { item("App tour", "A short walk through the app") }
                        .buttonStyle(.plain)
                    item("Version", Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—")
                }
                Section("Preferences") {
                    if store.canMutate {
                        NavigationLink { NativeDeviceManagementView() } label: { item("Devices", "Names, icons and subscriptions of your vehicles") }
                    }
                    NavigationLink { NativeAccountView() } label: { item("My account", "Name, password, add a vehicle") }
                    NavigationLink { SettingsView() } label: { item("Settings", "Account, vehicles, alerts, language") }
                    NavigationLink { NativeFeatureDirectory(adminOnly: false) } label: { item("Services", "Anti-theft, speed limits and more") }
                    Button(role: .destructive) { confirmSignOut = true } label: {
                        item("Sign out", store.user.map { "Signed in as \($0.displayName)" } ?? "")
                    }
                }
            }
            .navigationTitle("More")
            .confirmationDialog("Sign out of this phone? Vehicle alerts stop until you sign in again.", isPresented: $confirmSignOut, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { store.signOut() }
                Button("Cancel", role: .cancel) {}
            }
        }
    }

    private func item(_ title: String, _ hint: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).fontWeight(.medium)
            if !hint.isEmpty { Text(hint).font(.caption).foregroundStyle(.secondary) }
        }
    }
}
