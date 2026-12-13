import SwiftUI

struct DeviceProfileWrite: Encodable { let name: String?; let icon: String? }
struct DeviceAntiTheftWrite: Encodable { let enabled: Bool }
struct DeviceAntiTheftResult: Decodable { let deviceId: String; let enabled: Bool; enum CodingKeys: String, CodingKey { case enabled; case deviceId = "device_id" } }
struct DeviceSubscriptionInfo: Decodable {
    let deviceId: String
    let subscriptionEndDate: String?
    let subscriptionStatus: String
    let installedAt: String?
    let simExpiryDate: String?
    let secretCode: String?
    enum CodingKeys: String, CodingKey {
        case deviceId = "device_id", subscriptionEndDate = "subscription_end_date", subscriptionStatus = "subscription_status"
        case installedAt = "installed_at", simExpiryDate = "sim_expiry_date", secretCode = "secret_code"
    }
}
struct DeviceSubscriptionWrite: Encodable {
    let subscription_end_date: String?
    let installed_at: String?
    let sim_expiry_date: String?
}
struct DeviceSecretWrite: Encodable { let secret_code: String? }
struct DeviceSecretResult: Decodable { let deviceId: String; let secretCode: String; enum CodingKeys: String, CodingKey { case deviceId = "device_id", secretCode = "secret_code" } }
struct DeviceRelayState: Decodable {
    let enabled: Bool
    let commands: [DeviceCommandInfo]
    enum CodingKeys: String, CodingKey { case enabled, commands }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        enabled = try values.decodeIfPresent(Bool.self, forKey: .enabled) ?? false
        commands = try values.decodeIfPresent([DeviceCommandInfo].self, forKey: .commands) ?? []
    }
}
struct DeviceCommandInfo: Decodable, Identifiable {
    let id: Int
    let action: String
    let command: String
    let status: String
    let requestedAt: String
    let completedAt: String?
    let reply: String?
    let error: String?
    enum CodingKeys: String, CodingKey { case id, action, command, status, reply, error; case requestedAt = "requested_at"; case completedAt = "completed_at" }
}
/// The position a tracker gave in its answer to WHERE#.
struct DeviceLocatedPosition: Decodable, Sendable {
    let latitude: Double
    let longitude: Double
    let fixedAt: String?
    let gpsFixed: Bool
    enum CodingKeys: String, CodingKey { case latitude, longitude; case fixedAt = "fixed_at"; case gpsFixed = "gps_fixed" }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        latitude = try values.decode(Double.self, forKey: .latitude)
        longitude = try values.decode(Double.self, forKey: .longitude)
        fixedAt = try values.decodeIfPresent(String.self, forKey: .fixedAt)
        gpsFixed = try values.decodeIfPresent(Bool.self, forKey: .gpsFixed) ?? true
    }
}
/// GET /devices/{id}/locate: the newest WHERE# and, once answered, the position.
struct DeviceLocateResult: Decodable, Sendable {
    let command: DeviceCommandInfo?
    let position: DeviceLocatedPosition?
    var waiting: Bool { command?.status == "queued" || command?.status == "sent" }
}
struct DeviceRelayWrite: Encodable { let action: String; let password: String? }
struct DeviceRelayEnableWrite: Encodable { let enabled: Bool }
struct DeviceTrackerState: Decodable {
    let commands: [DeviceCommandInfo]
    let centerKnown: Bool?
    let centerNumber: String?
    enum CodingKeys: String, CodingKey { case commands; case centerKnown = "center_known"; case centerNumber = "center_number" }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        commands = try values.decodeIfPresent([DeviceCommandInfo].self, forKey: .commands) ?? []
        centerKnown = try values.decodeIfPresent(Bool.self, forKey: .centerKnown)
        centerNumber = try values.decodeIfPresent(String.self, forKey: .centerNumber)
    }
}
struct DeviceTrackerIntervalWrite: Encodable { let moving_s: Int; let parked_s: Int? }
struct DeviceTrackerCenterWrite: Encodable { let number: String? }
struct DeviceEmptyBody: Encodable {}
struct DeviceArchiveWrite: Encodable { let archived: Bool }
struct DeviceArchiveResult: Decodable { let archived: Bool }
struct DevicePacketEntry: Decodable, Identifiable {
    let id: Int
    let direction: String
    let at: String
    let name: String
    let summary: String
    let hex: String
    let crcOK: Bool
    enum CodingKeys: String, CodingKey { case id, direction, at, name, summary, hex; case crcOK = "crc_ok" }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(Int.self, forKey: .id)
        direction = try values.decode(String.self, forKey: .direction)
        at = try values.decode(String.self, forKey: .at)
        name = try values.decode(String.self, forKey: .name)
        summary = try values.decodeIfPresent(String.self, forKey: .summary) ?? ""
        hex = try values.decodeIfPresent(String.self, forKey: .hex) ?? ""
        crcOK = try values.decodeIfPresent(Bool.self, forKey: .crcOK) ?? true
    }
}
struct DevicePacketLog: Decodable {
    let capturing: Bool
    let until: String?
    let packets: [DevicePacketEntry]
    enum CodingKeys: String, CodingKey { case capturing, until, packets }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        capturing = try values.decodeIfPresent(Bool.self, forKey: .capturing) ?? false
        until = try values.decodeIfPresent(String.self, forKey: .until)
        packets = try values.decodeIfPresent([DevicePacketEntry].self, forKey: .packets) ?? []
    }
}

struct NativeDeviceManagementView: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        List(store.devices) { device in
            NavigationLink {
                NativeDeviceControlView(device: device)
            } label: {
                VStack(alignment: .leading, spacing: 3) {
                    Text(device.label).fontWeight(.semibold)
                    Text(device.deviceId).font(.caption.monospaced()).foregroundStyle(.secondary)
                    if let status = device.subscriptionStatus { Text("Subscription: \(status)").font(.caption2).foregroundStyle(.secondary) }
                }.padding(.vertical, 3)
            }
        }
        .navigationTitle("Devices")
        .refreshable { await store.refreshFleet() }
    }
}

struct NativeDeviceControlView: View {
    @Environment(AppStore.self) private var store
    let device: Device
    @State private var name = ""
    @State private var icon = "car"
    @State private var antiTheft = false
    @State private var subscription: DeviceSubscriptionInfo?
    @State private var relay: DeviceRelayState?
    @State private var tracker: DeviceTrackerState?
    @State private var packets: DevicePacketLog?
    @State private var password = ""
    @State private var movingSeconds = "30"
    @State private var parkedSeconds = "300"
    @State private var centerPhone = ""
    @State private var ignitionHealth: String?
    @State private var topPlaces: APIValue?
    @State private var subscriptionEnd = ""
    @State private var installedAt = ""
    @State private var simExpiry = ""
    @State private var message: String?
    @State private var busy = false
    @State private var secretCode: String?
    @State private var locate: DeviceLocateResult?

    private var isAdmin: Bool { store.user?.isAdmin == true && !store.isViewingAs }

    var body: some View {
        Form {
            Section("Vehicle profile") {
                TextField("Vehicle name", text: $name)
                Picker("Map icon", selection: $icon) {
                    ForEach(["car", "bike", "auto", "van", "truck", "bus"], id: \.self) { Text($0.capitalized).tag($0) }
                }
                Button("Save vehicle profile") { Task { await saveProfile() } }.disabled(busy)
            }
            Section("Anti-theft") {
                Toggle("Arm anti-theft", isOn: Binding(
                    get: { antiTheft },
                    set: { value in Task { await setAntiTheft(value) } }
                ))
                Text("When armed, the server raises an alert if this vehicle moves with ignition off.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if isAdmin {
                Section("Subscription and SIM") {
                    LabeledContent("Status", value: subscription?.subscriptionStatus ?? "Loading")
                    TextField("Subscription end (YYYY-MM-DD)", text: $subscriptionEnd)
                    TextField("Installed on (YYYY-MM-DD)", text: $installedAt)
                    TextField("SIM expires (YYYY-MM-DD)", text: $simExpiry)
                    Button("Save subscription dates") { Task { await saveSubscription() } }.disabled(busy)
                    Button("Remove subscription metering", role: .destructive) { Task { await clearSubscription() } }.disabled(busy)
                }
                Section("Share location") {
                    if let secretCode { Text("New share code: \(secretCode)").textSelection(.enabled) }
                    Button("Generate new share code") { Task { await generateCode() } }.disabled(busy)
                }
                Section("Where is it now?") {
                    Button("Where") { Task { await sendWhere() } }.disabled(busy || locate?.waiting == true)
                    Text("Asks the tracker for its position right now (WHERE#). Its answer is saved as a new position, so the map and history show it too.")
                        .font(.footnote).foregroundStyle(.secondary)
                    if let locate, let command = locate.command {
                        if locate.waiting {
                            HStack { ProgressView(); Text(command.status == "queued" ? "Waiting for the tracker to come online…" : "Sent — waiting for the tracker to answer…") }
                        } else if let p = locate.position {
                            let coords = String(format: "%.6f, %.6f", p.latitude, p.longitude)
                            if let url = URL(string: "https://maps.apple.com/?q=\(p.latitude),\(p.longitude)") {
                                Link(coords, destination: url).fontWeight(.semibold)
                            }
                            Text("Tracker answered · \(p.fixedAt ?? command.completedAt ?? command.requestedAt)").font(.caption).foregroundStyle(.secondary)
                            if !p.gpsFixed { Text("No GPS fix: this is its last known position").font(.caption).foregroundStyle(.orange) }
                            Text("Saved as the latest position").font(.caption).foregroundStyle(.secondary)
                        } else {
                            Text(command.error == "no_position" ? "The tracker answered without a position" : (command.error ?? command.status.capitalized))
                                .font(.caption).foregroundStyle(.red)
                            if let reply = command.reply { Text(reply).font(.caption) }
                        }
                    }
                }
                Section("Engine cut-off") {
                    Toggle("Enable cut-off controls", isOn: Binding(
                        get: { relay?.enabled ?? false },
                        set: { value in Task { await setRelayEnabled(value) } }
                    ))
                    SecureField("Admin password (required to cut)", text: $password)
                    HStack {
                        Button("Cut engine", role: .destructive) { Task { await relayCommand("cut") } }
                            .disabled(busy || !(relay?.enabled ?? false) || password.isEmpty)
                        Button("Restore engine") { Task { await relayCommand("restore") } }.disabled(busy)
                    }
                    ForEach(relay?.commands ?? []) { command in commandRow(command) }
                }
                Section("Tracker configuration") {
                    TextField("Moving interval (seconds)", text: $movingSeconds).keyboardType(.numberPad)
                    TextField("Parked interval (seconds)", text: $parkedSeconds).keyboardType(.numberPad)
                    Button("Queue tracker interval") { Task { await setTrackerInterval() } }.disabled(busy)
                    LabeledContent("SMS center", value: tracker?.centerNumber ?? "Not configured")
                    TextField("New authorized SMS number", text: $centerPhone).keyboardType(.phonePad)
                    Button("Set tracker SMS center") { Task { await setTrackerCenter() } }.disabled(busy || centerPhone.isEmpty)
                    Button("Remove SMS center", role: .destructive) { Task { await setTrackerCenter(remove: true) } }.disabled(busy || tracker?.centerKnown != true)
                    Button("Read tracker parameters") { Task { await readTrackerParams() } }.disabled(busy)
                    ForEach(tracker?.commands ?? []) { command in commandRow(command) }
                }
                Section("Vehicle diagnostics") {
                    LabeledContent("Ignition wiring", value: ignitionHealth ?? "Unknown")
                    if let topPlaces {
                        APIValueRow(value: topPlaces, title: "Top places · last 7 days")
                    } else {
                        Text("Top-place data unavailable").font(.caption).foregroundStyle(.secondary)
                    }
                }
                Section("Packet diagnostics") {
                    LabeledContent("Capture", value: packets?.capturing == true ? "Running" : "Stopped")
                    Button("Start 30-minute capture") { Task { await capture(true) } }.disabled(busy || packets?.capturing == true)
                    Button("Stop capture", role: .destructive) { Task { await capture(false) } }.disabled(busy || packets?.capturing != true)
                    ForEach(packets?.packets ?? []) { packet in
                        VStack(alignment: .leading, spacing: 3) {
                            Text("\(packet.direction.uppercased()) · \(packet.name)").fontWeight(.semibold)
                            Text(packet.at).font(.caption).foregroundStyle(.secondary)
                            Text(packet.summary).font(.caption)
                            Text(packet.hex).font(.caption2.monospaced()).foregroundStyle(.secondary).lineLimit(2)
                        }
                    }
                }
                Section("Vehicle visibility") {
                    Button("Archive vehicle", role: .destructive) { Task { await archive() } }.disabled(busy)
                }
            }
            if let message { Text(message).foregroundStyle(.secondary) }
            if busy { ProgressView() }
        }
        .navigationTitle(device.label)
        .task { await load() }
    }

    @ViewBuilder private func commandRow(_ command: DeviceCommandInfo) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("\(command.action.capitalized) · \(command.status.capitalized)").font(.caption.weight(.semibold))
            Text(command.requestedAt).font(.caption2).foregroundStyle(.secondary)
            if let reply = command.reply { Text(reply).font(.caption) }
            if let error = command.error { Text(error).font(.caption).foregroundStyle(.red) }
        }
    }

    private func load() async {
        name = device.name ?? device.deviceId
        icon = device.icon ?? "car"
        guard let token = store.vault.read() else { return }
        do {
            let anti: APIValue = try await store.api.request("anti-theft", token: token)
            antiTheft = anti["device_ids"]?.rows.contains { $0.display == device.deviceId } ?? false
            if isAdmin {
                async let sub: DeviceSubscriptionInfo = store.api.request("devices/\(device.id)/subscription", token: token)
                async let rel: DeviceRelayState = store.api.request("devices/\(device.id)/relay", token: token)
                async let trk: DeviceTrackerState = store.api.request("devices/\(device.id)/tracker", token: token)
                async let pkt: DevicePacketLog = store.api.request("devices/\(device.id)/packets", token: token)
                async let loc: DeviceLocateResult? = try? await store.api.request("devices/\(device.id)/locate", token: token)
                async let ignition: APIValue? = try? await store.api.request("devices/\(device.id)/ignition-health", token: token)
                async let places: APIValue? = try? await store.api.request("devices/\(device.id)/top-places", token: token, query: [.init(name: "days", value: "7")])
                subscription = try await sub
                relay = try await rel
                tracker = try await trk
                packets = try await pkt
                ignitionHealth = (await ignition)?["status"]?.display
                topPlaces = await places
                locate = await loc
                subscriptionEnd = subscription?.subscriptionEndDate ?? ""
                installedAt = subscription?.installedAt ?? ""
                simExpiry = subscription?.simExpiryDate ?? ""
            }
        } catch { message = error.localizedDescription }
    }

    private func run<T: Decodable & Sendable, Body: Encodable & Sendable>(_ path: String, method: String, body: Body) async throws -> T {
        guard let token = store.vault.read() else { throw APIError.unauthorized }
        return try await store.api.send(path, method: method, token: token, body: body)
    }

    private func saveProfile() async {
        busy = true; defer { busy = false }
        do {
            let _: APIValue = try await run("devices/\(device.id)", method: "PATCH", body: DeviceProfileWrite(name: name, icon: icon))
            message = "Vehicle profile saved."
            await store.refreshFleet()
        } catch { message = error.localizedDescription }
    }
    private func setAntiTheft(_ value: Bool) async {
        do {
            let _: DeviceAntiTheftResult = try await run("devices/\(device.id)/anti-theft", method: "PUT", body: DeviceAntiTheftWrite(enabled: value))
            message = value ? "Anti-theft armed." : "Anti-theft disarmed."
        } catch { antiTheft = !value; message = error.localizedDescription }
    }
    private func saveSubscription() async {
        busy = true; defer { busy = false }
        do {
            let wasUnmetered = subscription?.subscriptionEndDate == nil
            let updated: DeviceSubscriptionInfo = try await run(
                "devices/\(device.id)/subscription", method: "PUT",
                body: DeviceSubscriptionWrite(
                    subscription_end_date: subscriptionEnd.isEmpty ? subscription?.subscriptionEndDate : subscriptionEnd,
                    installed_at: installedAt.isEmpty ? nil : installedAt,
                    sim_expiry_date: simExpiry.isEmpty ? nil : simExpiry
                )
            )
            if wasUnmetered {
                let _: DeviceSubscriptionInfo = try await store.api.send("devices/\(device.id)/subscription", method: "DELETE", token: store.vault.read(), body: Optional<String>.none)
            }
            subscription = updated; message = "Subscription dates saved."
        } catch { message = error.localizedDescription }
    }
    private func clearSubscription() async {
        busy = true; defer { busy = false }
        do {
            let _: DeviceSubscriptionInfo = try await store.api.send("devices/\(device.id)/subscription", method: "DELETE", token: store.vault.read(), body: Optional<String>.none)
            await load(); message = "Subscription metering removed."
        } catch { message = error.localizedDescription }
    }
    private func generateCode() async {
        busy = true; defer { busy = false }
        do {
            let result: DeviceSecretResult = try await run("devices/\(device.id)/secret-code", method: "POST", body: DeviceSecretWrite(secret_code: nil))
            secretCode = result.secretCode
        } catch { message = error.localizedDescription }
    }
    private func setRelayEnabled(_ enabled: Bool) async {
        do {
            let state: DeviceRelayState = try await run("devices/\(device.id)/relay/enabled", method: "PUT", body: DeviceRelayEnableWrite(enabled: enabled))
            relay = state
        } catch { message = error.localizedDescription; await load() }
    }
    private func relayCommand(_ action: String) async {
        busy = true; defer { busy = false }
        do {
            let state: DeviceRelayState = try await run("devices/\(device.id)/relay", method: "POST", body: DeviceRelayWrite(action: action, password: action == "cut" ? password : nil))
            relay = state; password = ""; message = "Engine command queued."
        } catch { message = error.localizedDescription }
    }
    private func setTrackerInterval() async {
        guard let moving = Int(movingSeconds), let parked = Int(parkedSeconds) else { message = "Enter valid intervals in seconds."; return }
        busy = true; defer { busy = false }
        do {
            let parked = Int(parkedSeconds)
            if let parked, parked < 5 { message = "Parked interval must be at least 5 seconds."; return }
            let _: DeviceCommandInfo = try await run("devices/\(device.id)/tracker/interval", method: "POST", body: DeviceTrackerIntervalWrite(moving_s: moving, parked_s: parked))
            message = "Tracker interval command queued."
            await load()
        } catch { message = error.localizedDescription }
    }
    private func setTrackerCenter(remove: Bool = false) async {
        busy = true; defer { busy = false }
        do {
            let _: DeviceCommandInfo = try await run("devices/\(device.id)/tracker/center", method: "POST", body: DeviceTrackerCenterWrite(number: remove ? nil : centerPhone))
            centerPhone = ""; message = remove ? "Tracker SMS center removal queued." : "Tracker SMS center command queued."; await load()
        } catch { message = error.localizedDescription }
    }
    /// WHERE#, then looks for the answer every 3 s for as long as the API waits (5 minutes).
    private func sendWhere() async {
        busy = true
        do {
            let command: DeviceCommandInfo = try await run("devices/\(device.id)/locate", method: "POST", body: DeviceEmptyBody())
            locate = DeviceLocateResult(command: command, position: nil)
        } catch { message = error.localizedDescription; busy = false; return }
        busy = false
        guard let token = store.vault.read() else { return }
        let until = Date().addingTimeInterval(300)
        while Date() < until {
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            if Task.isCancelled { return }
            if let result: DeviceLocateResult = try? await store.api.request("devices/\(device.id)/locate", token: token) {
                locate = result
                if !result.waiting {
                    if result.position != nil { await store.refreshFleet() }
                    return
                }
            }
        }
    }
    private func readTrackerParams() async {
        busy = true; defer { busy = false }
        do {
            let _: DeviceCommandInfo = try await run("devices/\(device.id)/tracker/params", method: "POST", body: DeviceEmptyBody())
            message = "Tracker parameter-read command queued."; await load()
        } catch { message = error.localizedDescription }
    }
    private func capture(_ start: Bool) async {
        busy = true; defer { busy = false }
        do {
            if start {
                packets = try await run("devices/\(device.id)/packets/capture", method: "POST", body: CaptureBody(minutes: 30))
            } else {
                guard let token = store.vault.read() else { throw APIError.unauthorized }
                packets = try await store.api.send("devices/\(device.id)/packets/capture", method: "DELETE", token: token, body: Optional<String>.none)
            }
        } catch { message = error.localizedDescription }
    }
    private func archive() async {
        busy = true; defer { busy = false }
        do {
            let _: DeviceArchiveResult = try await run("devices/\(device.id)/archived", method: "PUT", body: DeviceArchiveWrite(archived: true))
            message = "Vehicle archived."
            await store.refreshFleet()
        } catch { message = error.localizedDescription }
    }
}
struct CaptureBody: Encodable { let minutes: Int }

struct NativeRenewalsView: View {
    @Environment(AppStore.self) private var store
    @State private var subscriptions: [String: DeviceSubscriptionInfo] = [:]
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(store.devices) { device in
                if let item = subscriptions[device.id] {
                    NavigationLink {
                        NativeDeviceControlView(device: device)
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(device.label).fontWeight(.semibold)
                            Text("Subscription ends: \(item.subscriptionEndDate ?? "Unmetered")")
                                .font(.caption).foregroundStyle(.secondary)
                            Text("SIM expires: \(item.simExpiryDate ?? "Not recorded") · Installed: \(item.installedAt ?? "Not recorded")")
                                .font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            if subscriptions.isEmpty && !loading { ContentUnavailableView("No subscription records", systemImage: "calendar") }
        }
        .navigationTitle("Renewals")
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard store.user?.isAdmin == true && !store.isViewingAs, let token = store.vault.read() else { return }
        loading = true; defer { loading = false }
        var results: [String: DeviceSubscriptionInfo] = [:]
        for device in store.devices {
            let value: DeviceSubscriptionInfo? = try? await store.api.request("devices/\(device.id)/subscription", token: token)
            if let value { results[device.id] = value }
        }
        subscriptions = results
        if results.isEmpty { error = "No subscription data could be loaded." } else { error = nil }
    }
}

