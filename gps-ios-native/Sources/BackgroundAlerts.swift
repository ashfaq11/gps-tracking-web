import UIKit
import BackgroundTasks
import UserNotifications

@MainActor
final class NativeAppDelegate: NSObject, UIApplicationDelegate {
    static let refreshIdentifier = "com.gpstracking.ios.alert-refresh"

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshIdentifier, using: nil) { task in
            guard let task = task as? BGAppRefreshTask else { task.setTaskCompleted(success: false); return }
            self.handle(task)
        }
        Self.scheduleNext()
        return true
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        Self.scheduleNext()
    }

    static func scheduleNext() {
        let request = BGAppRefreshTaskRequest(identifier: refreshIdentifier)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    private func handle(_ task: BGAppRefreshTask) {
        Self.scheduleNext()
        let work = Task {
            let success = await NativeBackgroundAlerts.refresh()
            task.setTaskCompleted(success: success)
            Self.scheduleNext()
        }
        task.expirationHandler = { work.cancel() }
    }
}

enum NativeBackgroundAlerts {
    private static let lastAlertKey = "gps.ios.lastBackgroundAlertID"

    @MainActor static func refresh() async -> Bool {
        guard !Task.isCancelled else { return false }
        let defaults = UserDefaults.standard
        guard defaults.object(forKey: "gps.ios.notificationsEnabled") as? Bool == true,
              defaults.object(forKey: "gps.ios.alertsEnabled") as? Bool != false else { return true }
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return true }
        let vault = TokenVault()
        guard let token = vault.read() else { return true }
        let base = Bundle.main.object(forInfoDictionaryKey: "API_BASE_URL") as? String ?? "https://gps-tracking-web.ashfaqonly1.workers.dev"
        guard let url = URL(string: base) else { return false }
        let api = APIClient(baseURL: url)
        let lastID = defaults.integer(forKey: lastAlertKey)
        do {
            let page: NativeAlertPage = try await api.request(
                "alerts", token: token,
                query: [
                    URLQueryItem(name: "page", value: "1"),
                    URLQueryItem(name: "size", value: "20"),
                    URLQueryItem(name: "after_id", value: String(lastID))
                ]
            )
            guard let newest = page.entries.map(\.id).max() else { return true }
            if lastID == 0 {
                defaults.set(newest, forKey: lastAlertKey)
                return true
            }
            let fresh = page.entries.filter { $0.id > lastID }.sorted { $0.id < $1.id }
            let enabledKinds: Set<String> = [
                "moving", "stopped", "ignition_on", "ignition_off", "idle",
                "overspeed", "harsh_braking", "harsh_acceleration",
                "geofence_enter", "geofence_exit", "power_cut", "sos", "tamper", "low_battery", "anti_theft"
            ]
            let allowed = fresh.filter { alert in
                switch alert.kind {
                case "moving", "stopped": return defaults.object(forKey: "gps.ios.alert.motion") as? Bool != false
                case "ignition_on", "ignition_off", "idle": return defaults.object(forKey: "gps.ios.alert.ignition") as? Bool != false
                case "overspeed": return defaults.object(forKey: "gps.ios.alert.overspeed") as? Bool != false
                case "harsh_braking", "harsh_acceleration": return defaults.object(forKey: "gps.ios.alert.harsh") as? Bool != false
                case "geofence_enter", "geofence_exit": return defaults.object(forKey: "gps.ios.alert.geofence") as? Bool != false
                default: return defaults.object(forKey: "gps.ios.alert.power") as? Bool != false
                }
            }
            for alert in allowed.suffix(8) {
                let content = UNMutableNotificationContent()
                content.title = title(alert.kind)
                content.body = "\(alert.deviceId) · \(alert.occurredAt)"
                content.sound = .default
                let request = UNNotificationRequest(
                    identifier: "gps-alert-\(alert.id)",
                    content: content,
                    trigger: nil
                )
                try await UNUserNotificationCenter.current().add(request)
            }
            defaults.set(newest, forKey: lastAlertKey)
            return true
        } catch { return false }
    }

    private static func title(_ kind: String) -> String {
        switch kind {
        case "moving": return "Vehicle started moving"
        case "stopped": return "Vehicle stopped"
        case "ignition_on": return "Ignition turned on"
        case "ignition_off": return "Ignition turned off"
        case "geofence_enter": return "Entered geofence"
        case "geofence_exit": return "Exited geofence"
        case "overspeed": return "Overspeed detected"
        case "harsh_braking": return "Harsh braking"
        case "harsh_acceleration": return "Harsh acceleration"
        default: return kind.replacingOccurrences(of: "_", with: " ").capitalized
        }
    }
}
