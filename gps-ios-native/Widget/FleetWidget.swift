import SwiftUI
import WidgetKit
import ActivityKit

struct FleetWidgetEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetFleetSnapshot?
}

struct FleetWidgetProvider: TimelineProvider {
    func placeholder(in context: Context) -> FleetWidgetEntry { FleetWidgetEntry(date: .now, snapshot: nil) }
    func getSnapshot(in context: Context, completion: @escaping (FleetWidgetEntry) -> Void) {
        completion(FleetWidgetEntry(date: .now, snapshot: readSnapshot()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<FleetWidgetEntry>) -> Void) {
        let entry = FleetWidgetEntry(date: .now, snapshot: readSnapshot())
        completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(15 * 60))))
    }
    private func readSnapshot() -> WidgetFleetSnapshot? {
        guard let data = UserDefaults(suiteName: "group.com.gpstracking.ios")?.data(forKey: "fleet.snapshot") else { return nil }
        return try? JSONDecoder().decode(WidgetFleetSnapshot.self, from: data)
    }
}

struct FleetWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: FleetWidgetEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack {
                Label("GPS Fleet", systemImage: "location.fill").font(.caption.weight(.semibold))
                Spacer()
                Text(entry.snapshot?.vehicles.count.description ?? "—").font(.caption2).foregroundStyle(.secondary)
            }
            if let vehicles = entry.snapshot?.vehicles, !vehicles.isEmpty {
                ForEach(vehicles.prefix(family == .systemSmall ? 2 : family == .systemMedium ? 3 : 5)) { vehicle in
                    HStack(spacing: 6) {
                        Image(systemName: "car.fill").foregroundStyle(vehicle.ignition == true ? .green : .secondary)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(vehicle.label).font(.caption.weight(.medium)).lineLimit(1)
                            Text(vehicle.speedKmh.map { "\($0) km/h" } ?? vehicle.lastSeen ?? "No GPS fix")
                                .font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        Circle().fill(vehicle.ignition == true ? .green : .gray).frame(width: 6, height: 6)
                    }
                }
            } else {
                Spacer()
                Text("Sign in to view your fleet").font(.caption).foregroundStyle(.secondary)
                Spacer()
            }
            Spacer(minLength: 0)
            if let updated = entry.snapshot?.generatedAt {
                Text("Updated \(updated, style: .relative) ago").font(.caption2).foregroundStyle(.tertiary)
            }
        }
        .padding()
        .containerBackground(.background, for: .widget)
    }
}

struct GPSTrackingFleetWidget: Widget {
    let kind = "GPSTrackingFleetWidget"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: FleetWidgetProvider()) { entry in
            FleetWidgetView(entry: entry)
        }
        .configurationDisplayName("GPS Fleet")
        .description("See your vehicles and latest status.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct FleetLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FleetLiveActivityAttributes.self) { context in
            HStack(spacing: 12) {
                Image(systemName: "car.fill").font(.title2).foregroundStyle(context.state.ignition == true ? .green : .secondary)
                VStack(alignment: .leading, spacing: 3) {
                    Text(context.attributes.vehicleName).font(.headline)
                    Text(context.state.speedKmh.map { "\($0) km/h" } ?? "Speed unavailable").font(.caption)
                    Text(context.state.updatedAt, style: .relative).font(.caption2).foregroundStyle(.secondary)
                }
                Spacer()
                if let lat = context.state.latitude, let lng = context.state.longitude {
                    Link(destination: URL(string: "http://maps.apple.com/?ll=\(lat),\(lng)")!) {
                        Image(systemName: "map.fill")
                    }
                }
            }.padding()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Image(systemName: "car.fill") }
                DynamicIslandExpandedRegion(.center) { Text(context.attributes.vehicleName).font(.headline) }
                DynamicIslandExpandedRegion(.trailing) { Text(context.state.speedKmh.map { "\($0)" } ?? "—").font(.caption) }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(context.state.ignition == true ? "Ignition on" : "Ignition off / unknown")
                        .font(.caption)
                }
            } compactLeading: {
                Image(systemName: "car.fill")
            } compactTrailing: {
                Text(context.state.speedKmh.map { "\($0)" } ?? "—").font(.caption2)
            } minimal: {
                Image(systemName: "car.fill")
            }
        }
    }
}

@main
struct GPSTrackingWidgetBundle: WidgetBundle {
    var body: some Widget {
        GPSTrackingFleetWidget()
        FleetLiveActivityWidget()
    }
}
