import Foundation

/// History opened on this phone, kept for `days` days so History still shows it with no
/// network -- the Android app's OfflineDb. One JSON file per account, vehicle and IST day,
/// merged by fix id, so loading part of a day never loses the rest. Only what History
/// already loaded is saved: nothing extra is fetched. Deleted on sign-out.
enum OfflineHistory {
    /// Days kept, today included; older files go when History opens.
    static let days = 7

    private static var ist: Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Kolkata") ?? .current
        return cal
    }

    private static var root: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("offline-history", isDirectory: true)
    }

    private static func dayString(_ date: Date) -> String {
        let c = ist.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    private static func oldestDay(now: Date = .now) -> String {
        dayString(ist.date(byAdding: .day, value: -(days - 1), to: now) ?? now)
    }

    private static func parse(_ text: String?) -> Date? {
        guard let text else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }

    /// The tracker's own time, else when the server received it.
    static func time(_ fix: Fix) -> Date? { parse(fix.fixedAt) ?? parse(fix.receivedAt) }

    private static func file(user: Int, device: String, day: String) -> URL? {
        let name = device.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? device
        return root?.appendingPathComponent("\(user)", isDirectory: true)
            .appendingPathComponent("\(name)_\(day).json")
    }

    private static func read(_ url: URL) -> [Fix] {
        guard let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([Fix].self, from: data)) ?? []
    }

    /// Saves a loaded period, one file per IST day inside the window.
    static func save(_ fixes: [Fix], user: Int, device: String) {
        let oldest = oldestDay()
        let byDay = Dictionary(grouping: fixes) { time($0).map(dayString) ?? "" }
        for (day, dayFixes) in byDay where !day.isEmpty && day >= oldest {
            guard let url = file(user: user, device: device, day: day) else { continue }
            var merged = Dictionary(read(url).map { ($0.id, $0) }, uniquingKeysWith: { old, _ in old })
            for fix in dayFixes { merged[fix.id] = fix }
            try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            if var dir = root {
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                try? dir.setResourceValues(values)
            }
            if let data = try? JSONEncoder().encode(Array(merged.values)) {
                try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
        }
    }

    /// What the phone has for `device` between `since` and `until`, oldest first.
    static func load(user: Int, device: String, since: Date, until: Date) -> [Fix] {
        var found: [Fix] = []
        var day = max(since, ist.date(byAdding: .day, value: -(days - 1), to: .now) ?? since)
        let last = dayString(until)
        var seen = Set<String>()
        while dayString(day) <= last, seen.count <= days {
            let name = dayString(day)
            if seen.insert(name).inserted, let url = file(user: user, device: device, day: name) {
                found += read(url)
            }
            guard let next = ist.date(byAdding: .day, value: 1, to: day) else { break }
            day = next
        }
        return found
            .filter { time($0).map { $0 >= since && $0 <= until } ?? false }
            .sorted { (time($0) ?? .distantPast) < (time($1) ?? .distantPast) }
    }

    /// Deletes days older than the window.
    static func prune() {
        guard let root else { return }
        let oldest = oldestDay()
        let fm = FileManager.default
        for userDir in (try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? [] {
            for url in (try? fm.contentsOfDirectory(at: userDir, includingPropertiesForKeys: nil)) ?? [] {
                let day = String(url.deletingPathExtension().lastPathComponent.suffix(10))
                if day < oldest { try? fm.removeItem(at: url) }
            }
        }
    }

    /// Sign-out: every saved day goes.
    static func clear() {
        if let root { try? FileManager.default.removeItem(at: root) }
    }
}
