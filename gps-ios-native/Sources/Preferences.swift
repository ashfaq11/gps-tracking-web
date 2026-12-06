import SwiftUI
import LocalAuthentication
import UserNotifications

struct NativePreferencesView: View {
    @AppStorage("gps.ios.appearance") private var appearance = "system"
    @AppStorage("gps.ios.biometricLock") private var lockEnabled = false
    @AppStorage("gps.ios.batterySaver") private var batterySaver = false
    @AppStorage("gps.ios.notificationsEnabled") private var notificationsEnabled = false
    @AppStorage("gps.ios.onboardingCompleted") private var onboardingCompleted = false
    @State private var status: String?
    @State private var notificationStatus = "Not requested"

    var body: some View {
        Form {
            Section("Appearance") {
                Picker("Theme", selection: $appearance) {
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
            }
            Section("Security") {
                Toggle("Require Face ID, Touch ID or passcode", isOn: Binding(
                    get: { lockEnabled },
                    set: { value in Task { await setLock(value) } }
                ))
                Text("Locks the app when it returns to the foreground after 30 seconds away.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section("Performance") {
                Toggle("Battery saver", isOn: $batterySaver)
                Text("Reduces nonessential map and interface activity. Live tracking remains available while the app is active.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section("Help") {
                Button("Replay setup tour") { onboardingCompleted = false }
            }
            Section("Notifications") {
                Toggle("Allow GPS Tracking notifications", isOn: Binding(
                    get: { notificationsEnabled },
                    set: { value in Task { await setNotifications(value) } }
                ))
                LabeledContent("Permission", value: notificationStatus)
                Text("This enables iOS notification permission. Remote background alert delivery still requires APNs configuration for the app and server.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if let status { Section { Text(status).foregroundStyle(.secondary) } }
        }
        .navigationTitle("Preferences")
        .task { await refreshNotificationStatus() }
    }

    private func setLock(_ enabled: Bool) async {
        if !enabled { lockEnabled = false; status = "App lock disabled."; return }
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            status = error?.localizedDescription ?? "Set a device passcode to enable app lock."
            return
        }
        do {
            let success = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Enable GPS Tracking app lock")
            lockEnabled = success
            status = success ? "App lock enabled." : "Authentication was not completed."
        } catch { status = error.localizedDescription }
    }

    private func setNotifications(_ enabled: Bool) async {
        if !enabled {
            notificationsEnabled = false
            status = "Notifications disabled in this app."
            return
        }
        do {
            let granted = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])
            notificationsEnabled = granted
            status = granted ? "Notification permission granted." : "Notification permission was not granted."
            await refreshNotificationStatus()
        } catch { status = error.localizedDescription }
    }

    private func refreshNotificationStatus() async {
        notificationStatus = await withCheckedContinuation { continuation in
            UNUserNotificationCenter.current().getNotificationSettings { settings in
                let value: String
                switch settings.authorizationStatus {
                case .authorized, .provisional, .ephemeral: value = "Allowed"
                case .denied: value = "Denied in iOS Settings"
                case .notDetermined: value = "Not requested"
                @unknown default: value = "Unknown"
                }
                continuation.resume(returning: value)
            }
        }
    }
}
