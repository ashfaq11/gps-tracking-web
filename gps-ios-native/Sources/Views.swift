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
            VehicleSummarySection(device: device)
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
