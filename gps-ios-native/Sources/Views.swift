// SwiftUI views are composed in Views.swift and OperationsViews.swift.
import SwiftUI
import MapKit

struct LoginView: View {
    @Environment(AppStore.self) private var store
    @State private var username = ""
    @State private var password = ""
    @State private var showSignup = false
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(uiColor: .systemBackground), Color.accentColor.opacity(0.12)], startPoint: .topLeading, endPoint: .bottomTrailing).ignoresSafeArea()
            VStack(alignment: .leading, spacing: 22) {
                Image(systemName: "location.circle.fill").font(.system(size: 48)).foregroundStyle(.tint)
                Text("GPS Tracking").font(.largeTitle.bold())
                Text("Sign in to monitor your fleet").foregroundStyle(.secondary)
                TextField("Username", text: $username).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled().padding().background(.background, in: RoundedRectangle(cornerRadius: 14))
                SecureField("Password", text: $password).textContentType(.password).padding().background(.background, in: RoundedRectangle(cornerRadius: 14))
                if let error = store.error { Text(error).foregroundStyle(.red).font(.footnote) }
                Button { Task { await store.signIn(username: username, password: password) } } label: {
                    HStack { Spacer(); if store.isLoading { ProgressView().tint(.white) }; Text("Sign in").fontWeight(.semibold); Spacer() }
                        .padding().foregroundStyle(.white).background(Color.accentColor, in: RoundedRectangle(cornerRadius: 14))
                }.disabled(username.isEmpty || password.isEmpty || store.isLoading)
                Button("Create an account") { showSignup = true }
                    .frame(maxWidth: .infinity)
            }.padding(28)
        }
        .sheet(isPresented: $showSignup) { NativeSignupView() }
    }
}

struct MainTabView: View {
    var body: some View {
        TabView {
            DashboardView().tabItem { Label("Home", systemImage: "square.grid.2x2") }
            FleetView().tabItem { Label("Vehicles", systemImage: "car.side") }
            LiveMapView().tabItem { Label("Live map", systemImage: "map") }
            ReportsView().tabItem { Label("Reports", systemImage: "chart.bar") }
            MoreView().tabItem { Label("More", systemImage: "ellipsis") }
        }
    }
}

struct DashboardView: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        NavigationStack {
            List {
                Section("Fleet overview") {
                    LabeledContent("Vehicles", value: "\(store.devices.count)")
                    LabeledContent("Online / recently seen", value: "\(store.devices.filter { $0.lastSeen != nil }.count)")
                }
                Section("Vehicles") {
                    ForEach(store.devices.prefix(5)) { device in NavigationLink(device.label) { VehicleDetailView(device: device) } }
                }
            }
            .navigationTitle("Dashboard")
            .refreshable { await store.refreshFleet() }
        }
    }
}

struct FleetView: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        NavigationStack {
            List(store.devices) { device in NavigationLink { VehicleDetailView(device: device) } label: {
                HStack(spacing: 12) {
                    Image(systemName: "car.side.fill").font(.title2).foregroundStyle(.tint).frame(width: 38)
                    VStack(alignment: .leading) { Text(device.label).fontWeight(.semibold); Text(device.deviceId).font(.caption.monospaced()).foregroundStyle(.secondary) }
                    Spacer()
                    if device.ignition == true { Label("Ignition", systemImage: "key.fill").font(.caption).foregroundStyle(.green) }
                }.padding(.vertical, 4)
            }}
            .navigationTitle("Vehicles").refreshable { await store.refreshFleet() }
        }
    }
}

struct LiveMapView: View {
    @Environment(AppStore.self) private var store
    @AppStorage("gps.ios.batterySaver") private var batterySaver = false
    @State private var position: MapCameraPosition = .automatic
    @State private var selectedDeviceID: String?
    private var vehicleAnnotations: some MapContent {
        ForEach(store.devices) { device in
            if let fix = store.live.latest[device.id] ?? store.selectedFixes[device.id]?.last {
                Annotation(device.label, coordinate: CLLocationCoordinate2D(latitude: fix.latitude, longitude: fix.longitude)) {
                    vehicleMarker(for: device)
                }
            }
        }
    }

    private func vehicleMarker(for device: Device) -> some View {
        Button {
            selectedDeviceID = device.id
            Task { await store.live.setFocus(device.id) }
        } label: {
            Image(systemName: "car.fill")
                .padding(9)
                .background(
                    selectedDeviceID == device.id
                        ? Color.orange.opacity(0.25)
                        : Color.primary.opacity(0.08),
                    in: Circle()
                )
                .foregroundStyle(selectedDeviceID == device.id ? Color.orange : Color.accentColor)
        }
        .buttonStyle(.plain)
    }

    var body: some View {
        NavigationStack {
            Map(position: $position) {
                vehicleAnnotations
            }
            .mapControls {
                MapCompass()
                if !batterySaver { MapScaleView(); MapUserLocationButton() }
            }
            .navigationTitle(store.live.connected ? "Live map · Connected" : "Live map · Reconnecting")
            .safeAreaInset(edge: .bottom) {
                if let selectedID = selectedDeviceID, let device = store.devices.first(where: { $0.id == selectedID }) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(device.label).fontWeight(.semibold)
                            if let fix = store.live.latest[device.id] {
                                Text("\(fix.speedKmh ?? 0) km/h · \(fix.fixedAt ?? fix.receivedAt)")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        NavigationLink("Details") { VehicleDetailView(device: device) }.buttonStyle(.bordered)
                        Button { selectedDeviceID = nil; Task { await store.live.setFocus(nil) } } label: { Image(systemName: "xmark.circle.fill") }
                            .buttonStyle(.plain)
                    }
                    .padding().background(.regularMaterial)
                }
            }
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button { Task {
                await store.refreshFleet()
                if !batterySaver { for d in store.devices { await store.loadHistory(for: d) } }
            } } label: { Image(systemName: "arrow.clockwise") } } }
            .task { if !batterySaver { for device in store.devices { await store.loadHistory(for: device) } } }
        }
    }
}

struct VehicleDetailView: View {
    @Environment(AppStore.self) private var store
    let device: Device

    private var shouldShowReportingHelp: Bool {
        guard let lastSeen = device.lastSeen else { return true }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = formatter.date(from: lastSeen) ?? ISO8601DateFormatter().date(from: lastSeen)
        guard let date else { return false }
        return Date().timeIntervalSince(date) > 60 * 60
    }

    var body: some View {
        List {
            Section("Vehicle") {
                LabeledContent("IMEI", value: device.deviceId)
                LabeledContent("Last seen", value: device.lastSeen ?? "No data")
                LabeledContent("Ignition", value: device.ignition == true ? "On" : "Off / unknown")
                LabeledContent("Battery level", value: device.batteryLevel.map(String.init) ?? "—")
                LabeledContent("Signal", value: device.gsmLevel.map(String.init) ?? "—")
            }
            if shouldShowReportingHelp {
                Section("Reporting") {
                    DisclosureGroup {
                        VStack(alignment: .leading, spacing: 10) {
                            Label("A parked tracker may report only every few minutes. Wait for its configured parked interval.", systemImage: "clock")
                            Label("Check the tracker’s vehicle power connection and confirm the SIM has active mobile data.", systemImage: "antenna.radiowaves.left.and.right")
                            Text("Reporting frequency depends on tracker settings and network availability.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        .font(.footnote)
                        .padding(.vertical, 6)
                    } label: {
                        Label("Why isn’t it reporting?", systemImage: "exclamationmark.triangle.fill")
                            .foregroundStyle(.orange)
                    }
                }
            }
            Section("Vehicle controls") {
                if store.canMutate {
                    NavigationLink("Manage vehicle") { NativeDeviceControlView(device: device) }
                }
            }
            Section("Live Activity") {
                if store.liveActivityVehicleID == device.id {
                    Label("Tracking on Lock Screen and Dynamic Island", systemImage: "livephoto").foregroundStyle(.green)
                    Button("Stop Live Activity", role: .destructive) { Task { await store.stopLiveActivity() } }
                } else {
                    Button("Show on Lock Screen and Dynamic Island") {
                        Task {
                            do { try await store.startLiveActivity(for: device) }
                            catch { store.error = error.localizedDescription }
                        }
                    }
                }
            }
            Section("Recent positions") {
                ForEach(store.selectedFixes[device.id] ?? []) { fix in
                    VStack(alignment: .leading) {
                        Text(fix.fixedAt ?? fix.receivedAt).font(.caption).foregroundStyle(.secondary)
                        Text(String(format: "%.5f, %.5f", fix.latitude, fix.longitude)).font(.system(.body, design: .monospaced))
                        Text("Speed: \(fix.speedKmh ?? 0) km/h")
                    }
                }
            }
        }.navigationTitle(device.label).task { await store.loadHistory(for: device) }
    }
}

struct ReportsView: View {
    var body: some View { NavigationStack { NativeReportsView() } }
}

struct MoreView: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        NavigationStack {
            List {
                Section("Monitor") {
                    NavigationLink("Geofences") { NativeGeofenceManagerView() }
                    NavigationLink("Geofence activity") { NativeGeofenceActivityView() }
                    NavigationLink("History") { NativeHistoryView() }
                }
                Section("Insights") {
                    NavigationLink("Reports") { NativeReportsView() }
                    NavigationLink("Notifications") { NativeAlertsView() }
                    NavigationLink("GPS AI") { NativeAskAIView() }
                }
                if store.user?.isAdmin == true && !store.isViewingAs {
                    Section("People & Sales") {
                        NavigationLink("Users") { NativeAdminUsersView() }
                        NavigationLink("Orders and commerce") { NativeCommerceAdminView() }
                    }
                    Section("Operations") {
                        NavigationLink("Trackers and renewals") { NativeFeatureDirectory(adminOnly: true) }
                        NavigationLink("Announcements") { NativeCommerceAdminView() }
                    }
                    Section("Diagnostics") {
                        NavigationLink("Audit log and server logs") { NativeAdminDiagnosticsView() }
                        NavigationLink("System health and app crashes") { NativeFeatureDirectory(adminOnly: true) }
                    }
                }
                Section("Help & Updates") {
                    NavigationLink("Tracker shop") { NativeShopView() }
                    NavigationLink("My orders") { NativeMyOrdersView() }
                    NavigationLink("Support") { NativeSupportView() }
                }
                Section("Preferences") {
                    if store.canMutate {
                        NavigationLink("Device management") { NativeDeviceManagementView() }
                    }
                    NavigationLink("Settings") { SettingsView() }
                    NavigationLink("My account") { NativeAccountView() }
                    NavigationLink("Services") { NativeFeatureDirectory(adminOnly: false) }
                }
                Section {
                    Button("Sign out", role: .destructive) { store.signOut() }
                }
            }.navigationTitle("More")
        }
    }
}

struct SettingsView: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        Form {
            Section("Account") {
                LabeledContent("Signed in as", value: store.user?.displayName ?? "")
                LabeledContent("Role", value: store.user?.role.capitalized ?? "")
            }
            Section("App") {
                NavigationLink("Preferences") { NativePreferencesView() }
            }
            Section("Map") { NavigationLink("Map provider settings") { NativeMapSettingsView() } }
        }.navigationTitle("Settings")
    }
}
struct PlaceholderView: View {
    let title: String
    let detail: String
    var body: some View { ContentUnavailableView(title, systemImage: "wrench.and.screwdriver", description: Text(detail + ". This screen is reserved for the remaining Android-parity implementation.")) }
}
