// SwiftUI views are composed in Views.swift and OperationsViews.swift.
import SwiftUI
import MapKit

struct LoginView: View {
    @Environment(AppStore.self) private var store
    @State private var username = ""
    @State private var password = ""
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
            }.padding(28)
        }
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
    @State private var position: MapCameraPosition = .automatic
    var body: some View {
        NavigationStack {
            Map(position: $position) {
                ForEach(store.devices) { device in
                    if let fix = store.selectedFixes[device.id]?.last {
                        Annotation(device.label, coordinate: CLLocationCoordinate2D(latitude: fix.latitude, longitude: fix.longitude)) {
                            Image(systemName: "car.fill").padding(8).background(.regularMaterial, in: Circle()).foregroundStyle(.tint)
                        }
                    }
                }
            }
            .mapControls { MapCompass(); MapScaleView(); MapUserLocationButton() }
            .navigationTitle("Live map")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button { Task { await store.refreshFleet(); for d in store.devices { await store.loadHistory(for: d) } } } label: { Image(systemName: "arrow.clockwise") } } }
            .task { for device in store.devices { await store.loadHistory(for: device) } }
        }
    }
}

struct VehicleDetailView: View {
    @Environment(AppStore.self) private var store
    let device: Device
    var body: some View {
        List {
            Section("Vehicle") {
                LabeledContent("IMEI", value: device.deviceId)
                LabeledContent("Last seen", value: device.lastSeen ?? "No data")
                LabeledContent("Ignition", value: device.ignition == true ? "On" : "Off / unknown")
                LabeledContent("Battery level", value: device.batteryLevel.map(String.init) ?? "—")
                LabeledContent("Signal", value: device.gsmLevel.map(String.init) ?? "—")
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
    @Environment(AppStore.self) private var store
    var body: some View {
        NavigationStack {
            List {
                Button("Load last 24 hours") { Task { await store.loadReport() } }
                if let report = store.report {
                    Section("Trip summary") {
                        LabeledContent("Distance", value: report.totals.distanceKm.formatted(.number.precision(.fractionLength(1))) + " km")
                        LabeledContent("Halts", value: "\(report.totals.haltCount)")
                        LabeledContent("Vehicles", value: "\(report.totals.devices)")
                    }
                }
            }.navigationTitle("Reports")
        }
    }
}

struct MoreView: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        NavigationStack {
            List {
                NavigationLink("Notifications") { PlaceholderView(title: "Notifications", detail: "Alert history and unread state") }
                NavigationLink("Geofences") { PlaceholderView(title: "Geofences", detail: "View and manage assigned zones") }
                NavigationLink("History") { PlaceholderView(title: "History", detail: "Choose a vehicle and time window") }
                NavigationLink("Settings") { SettingsView() }
                NavigationLink("My account") { PlaceholderView(title: "My account", detail: "Profile and password") }
                if store.user?.isAdmin == true {
                    Section("Administration") {
                        NavigationLink("Users") { PlaceholderView(title: "Users", detail: "Account, role, feature and vehicle access administration") }
                        NavigationLink("Trackers") { PlaceholderView(title: "Trackers", detail: "Tracker approvals and configuration") }
                        NavigationLink("Orders") { PlaceholderView(title: "Orders", detail: "Manage customer orders") }
                        NavigationLink("System health") { PlaceholderView(title: "System health", detail: "Operational diagnostics") }
                    }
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
            Section("Map") { Text("Apple MapKit is the native iOS map provider. Map controls can be extended with server-managed provider availability.") }
        }.navigationTitle("Settings")
    }
}
struct PlaceholderView: View {
    let title: String
    let detail: String
    var body: some View { ContentUnavailableView(title, systemImage: "wrench.and.screwdriver", description: Text(detail + ". This screen is reserved for the remaining Android-parity implementation.")) }
}
