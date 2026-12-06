import SwiftUI

struct NativeAdminEmptyBody: Encodable {}

struct AdminUserWriteBody: Encodable {
    let username: String?
    let password: String?
    let full_name: String?
    let email: String?
    let mobile: String?
    let role: String
    let is_active: Bool?
    let devices: [String]
    let geofence_enabled: Bool
    let driving_enabled: Bool
    let engine_hours_enabled: Bool
    let halts_enabled: Bool
    let disabled_features: [String]
}

struct NativeAdminUsersView: View {
    @Environment(AppStore.self) private var store
    @State private var users: [User] = []
    @State private var showCreate = false
    @State private var error: String?

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(users) { user in
                NavigationLink {
                    NativeAdminUserEditor(user: user) { updated in
                        if let index = users.firstIndex(where: { $0.id == updated.id }) { users[index] = updated }
                    }
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(user.displayName).fontWeight(.semibold)
                            Text("\(user.username) · \(user.role.capitalized)").font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if !user.isActive { Text("Disabled").font(.caption).foregroundStyle(.red) }
                    }
                }
                .swipeActions(edge: .trailing) {
                    if !user.isAdmin && user.isActive {
                        Button("View as") { Task { await viewAs(user) } }.tint(.orange)
                    }
                }
            }
        }
        .navigationTitle("Users")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { showCreate = true } label: { Image(systemName: "plus") }
            }
        }
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $showCreate) {
            NavigationStack {
                NativeAdminUserEditor(user: nil) { created in users.insert(created, at: 0) }
            }
        }
    }

    private func viewAs(_ target: User) async {
        guard store.user?.isAdmin == true && !store.isViewingAs, !store.isViewingAs, let token = store.vault.read() else { return }
        do {
            let result: LoginResponse = try await store.api.send("users/\(target.id)/view-as", method: "POST", token: token, body: NativeAdminEmptyBody())
            store.startViewAs(result)
        } catch { self.error = error.localizedDescription }
    }

    private func load() async {
        guard store.user?.isAdmin == true && !store.isViewingAs, let token = store.vault.read() else { return }
        do { users = try await store.api.request("users", token: token) }
        catch { self.error = error.localizedDescription }
    }
}

struct NativeAdminUserEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let user: User?
    let onSaved: (User) -> Void

    @State private var username = ""
    @State private var password = ""
    @State private var fullName = ""
    @State private var email = ""
    @State private var mobile = ""
    @State private var role = "user"
    @State private var active = true
    @State private var deviceIDs = ""
    @State private var enabledFeatures = Set(["trend", "reports", "history", "shop", "share"])
    @State private var geofences = false
    @State private var driving = false
    @State private var engineHours = false
    @State private var halts = false
    @State private var saving = false
    @State private var error: String?

    private let featureNames = [("trend", "Trend reports"), ("reports", "Reports"), ("history", "History"), ("shop", "Tracker shop"), ("share", "Share tracking")]

    var body: some View {
        Form {
            Section("Account") {
                if user == nil { TextField("Username", text: $username).textInputAutocapitalization(.never).autocorrectionDisabled() }
                else { LabeledContent("Username", value: user?.username ?? "") }
                SecureField(user == nil ? "Temporary password" : "Reset password (optional)", text: $password)
                TextField("Full name", text: $fullName)
                TextField("Email", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                TextField("Mobile", text: $mobile).keyboardType(.phonePad)
                Picker("Role", selection: $role) {
                    Text("User").tag("user")
                    Text("Viewer (read-only)").tag("viewer")
                    Text("Admin").tag("admin")
                }
                if user != nil { Toggle("Account active", isOn: $active) }
            }
            Section("Vehicle access") {
                TextField("Device IDs, comma separated", text: $deviceIDs, axis: .vertical)
                    .lineLimit(2...5)
                Text("Admins automatically see all vehicles. For other roles, list only the device IDs this account may access.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section("Additional permissions") {
                Toggle("Geofences and geofence reports", isOn: $geofences)
                Toggle("Driving report", isOn: $driving)
                Toggle("Engine-hours report", isOn: $engineHours)
                Toggle("Halts report", isOn: $halts)
            }
            Section("Everyday features") {
                ForEach(Array(featureNames.enumerated()), id: \.offset) { entry in
                    Toggle(entry.element.1, isOn: featureBinding(entry.element.0))
                }
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
        }
        .navigationTitle(user == nil ? "Create user" : "Edit user")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                Button("Save") { Task { await save() } }.disabled(saving || (user == nil && (username.isEmpty || password.isEmpty)))
            }
        }
        .onAppear { populate() }
    }

    private func featureBinding(_ key: String) -> Binding<Bool> {
        Binding(
            get: { enabledFeatures.contains(key) },
            set: { if $0 { enabledFeatures.insert(key) } else { enabledFeatures.remove(key) } }
        )
    }

    private func populate() {
        guard let user else { return }
        username = user.username
        fullName = user.fullName ?? ""
        email = user.email ?? ""
        mobile = user.mobile ?? ""
        role = user.role
        active = user.isActive
        deviceIDs = user.devices.joined(separator: ", ")
        enabledFeatures = Set(["trend", "reports", "history", "shop", "share"].filter { !user.disabledFeatures.contains($0) })
        geofences = user.geofenceEnabled
        driving = user.drivingEnabled
        engineHours = user.engineHoursEnabled
        halts = user.haltsEnabled
    }

    private func save() async {
        guard let token = store.vault.read() else { return }
        saving = true; error = nil
        defer { saving = false }
        let ids = deviceIDs.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        let body = AdminUserWriteBody(
            username: user == nil ? username : nil,
            password: password.isEmpty ? nil : password,
            full_name: fullName.isEmpty ? nil : fullName,
            email: email.isEmpty ? nil : email,
            mobile: mobile.isEmpty ? nil : mobile,
            role: role,
            is_active: user == nil ? nil : active,
            devices: ids,
            geofence_enabled: geofences,
            driving_enabled: driving,
            engine_hours_enabled: engineHours,
            halts_enabled: halts,
            disabled_features: ["trend", "reports", "history", "shop", "share"].filter { !enabledFeatures.contains($0) }
        )
        do {
            let saved: User
            if let user {
                saved = try await store.api.send("users/\(user.id)", method: "PATCH", token: token, body: body)
            } else {
                saved = try await store.api.send("users", method: "POST", token: token, body: body)
            }
            onSaved(saved)
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}
