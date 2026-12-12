import SwiftUI

extension APIValue {
    var double: Double? { if case .number(let v) = self { v } else { nil } }
    var int: Int? { double.map { Int($0) } }
}

enum IST {
    static var calendar: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Asia/Kolkata") ?? .current; return c }
    static func dayWindow(_ day: Date) -> (since: Date, until: Date) {
        let start = calendar.startOfDay(for: day)
        return (start, calendar.date(byAdding: .day, value: 1, to: start) ?? start)
    }
    static func isToday(_ day: Date) -> Bool { calendar.isDateInToday(day) }
    static func isYesterday(_ day: Date) -> Bool { calendar.isDateInYesterday(day) }
}

func formatDistance(_ km: Double?) -> String { km.map { String(format: "%.1f km", $0) } ?? "–" }
func formatMinutes(_ minutes: Double?) -> String {
    guard let minutes else { return "–" }
    let total = Int(minutes.rounded())
    return total >= 60 ? "\(total / 60) h \(total % 60) min" : "\(total) min"
}

struct KpiTile: View {
    let title: String; let value: String
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(10)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
    }
}

struct FilterChip: View {
    let text: String; let selected: Bool; var icon: String?
    var body: some View {
        HStack(spacing: 4) {
            if let icon { Image(systemName: icon).font(.caption) }
            Text(text).font(.subheadline).lineLimit(1)
        }
        .padding(.horizontal, 12).padding(.vertical, 6)
        .background(selected ? Color.accentColor.opacity(0.2) : Color(.secondarySystemBackground), in: Capsule())
        .overlay(Capsule().stroke(selected ? Color.accentColor : Color.clear))
        .foregroundStyle(selected ? Color.accentColor : Color.primary)
    }
}

/// A trip report the way Android shows it: totals as tiles, then a card per vehicle.
struct TripReportSummary: View {
    @Environment(AppStore.self) private var store
    let result: APIValue

    var body: some View {
        if let totals = result["totals"] {
            Section("Totals") {
                Grid(horizontalSpacing: 8, verticalSpacing: 8) {
                    GridRow { KpiTile(title: "Distance", value: formatDistance(totals["distance_km"]?.double)); KpiTile(title: "Running time", value: formatMinutes(totals["running_minutes"]?.double)) }
                    GridRow {
                        KpiTile(title: "Halts", value: totals["halt_count"]?.int.map(String.init) ?? "–")
                        KpiTile(title: "Top speed", value: totals["max_speed_kmh"]?.int.map { "\($0) km/h" } ?? "–")
                    }
                }.listRowInsets(.init(top: 8, leading: 12, bottom: 8, trailing: 12))
            }
        }
        if case .array(let devices)? = result["devices"] {
            Section("Vehicles") {
                ForEach(Array(devices.enumerated()), id: \.offset) { _, row in
                    let id = row["device_id"].map(\.display) ?? ""
                    VStack(alignment: .leading, spacing: 4) {
                        Text(store.devices.first { $0.id == id }?.label ?? id).fontWeight(.semibold)
                        Text([formatDistance(row["distance_km"]?.double), "Running " + formatMinutes(row["running_minutes"]?.double),
                              (row["halt_count"]?.int).map { "\($0) halts" }, row["max_speed_kmh"]?.int.map { "top \($0) km/h" }]
                            .compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary)
                    }.padding(.vertical, 2)
                }
            }
        }
    }
}
