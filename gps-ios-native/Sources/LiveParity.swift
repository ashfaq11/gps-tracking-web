import SwiftUI
import MapKit

// MARK: - Live map (Android Live tab: status-coloured markers, selected-vehicle card, map style, fit all)

struct LiveMapView: View {
    @Environment(AppStore.self) private var store
    @AppStorage("gps.ios.batterySaver") private var batterySaver = false
    @AppStorage("gps.ios.mapStyle") private var mapStyleRaw = "standard"
    @State private var position: MapCameraPosition = .automatic
    @State private var selectedDeviceID: String?
    @State private var didFit = false

    private func fix(for device: Device) -> Fix? { store.live.latest[device.id] ?? store.selectedFixes[device.id]?.last }
    private func coordinate(_ fix: Fix) -> CLLocationCoordinate2D { .init(latitude: fix.latitude, longitude: fix.longitude) }

    private var style: MapStyle {
        switch mapStyleRaw {
        case "satellite": .imagery(elevation: .realistic)
        case "hybrid": .hybrid(elevation: .realistic)
        default: .standard(elevation: .realistic, pointsOfInterest: .excludingAll)
        }
    }

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 30)) { context in
                Map(position: $position) {
                    ForEach(store.devices) { device in
                        if let fix = fix(for: device) {
                            Annotation(device.label, coordinate: coordinate(fix), anchor: .center) {
                                marker(device, fix, now: context.date)
                            }
                        }
                    }
                    if let id = selectedDeviceID, let trail = store.selectedFixes[id], trail.count > 1 {
                        MapPolyline(coordinates: trail.map(coordinate)).stroke(SpeedBands.colors[0], lineWidth: 4)
                    }
                }
                .mapStyle(style)
                .mapControls {
                    MapCompass()
                    if !batterySaver { MapScaleView(); MapUserLocationButton() }
                }
            }
            .navigationTitle(store.live.connected ? "Live" : "Live · reconnecting")
            .navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .bottom) { selectedCard }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        Picker("Map", selection: $mapStyleRaw) {
                            Text("Map").tag("standard"); Text("Satellite").tag("satellite"); Text("Hybrid").tag("hybrid")
                        }
                    } label: { Image(systemName: "square.2.layers.3d") }
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { fitAll() } label: { Image(systemName: "scope") }
                    Button { Task { await reload() } } label: { Image(systemName: "arrow.clockwise") }
                }
            }
            .task {
                await reload()
                if !didFit { fitAll(); didFit = true }
            }
        }
    }

    private func reload() async {
        await store.refreshFleet()
        if !batterySaver { for d in store.devices { await store.loadHistory(for: d) } }
    }

    private func fitAll() {
        let coordinates = store.devices.compactMap { fix(for: $0) }.map(coordinate)
        guard let first = coordinates.first else { return }
        if coordinates.count == 1 {
            position = .region(MKCoordinateRegion(center: first, span: .init(latitudeDelta: 0.02, longitudeDelta: 0.02)))
            return
        }
        let lats = coordinates.map(\.latitude), lngs = coordinates.map(\.longitude)
        let center = CLLocationCoordinate2D(latitude: (lats.min()! + lats.max()!) / 2, longitude: (lngs.min()! + lngs.max()!) / 2)
        let span = MKCoordinateSpan(latitudeDelta: max((lats.max()! - lats.min()!) * 1.4, 0.01), longitudeDelta: max((lngs.max()! - lngs.min()!) * 1.4, 0.01))
        position = .region(MKCoordinateRegion(center: center, span: span))
    }

    private func marker(_ device: Device, _ fix: Fix, now: Date) -> some View {
        let status = StatusClock.status(device.lastSeen, now: now)
        let selected = selectedDeviceID == device.id
        return Button {
            selectedDeviceID = device.id
            Task { await store.live.setFocus(device.id); await store.loadHistory(for: device) }
        } label: {
            VStack(spacing: 2) {
                ZStack {
                    Circle().fill(status.color).frame(width: selected ? 38 : 30, height: selected ? 38 : 30)
                        .overlay(Circle().stroke(.white, lineWidth: 2)).shadow(radius: 2)
                    Image(systemName: (fix.speedKmh ?? 0) > 3 ? "location.north.fill" : "car.fill")
                        .font(.system(size: selected ? 17 : 14)).foregroundStyle(.white)
                        .rotationEffect(.degrees((fix.speedKmh ?? 0) > 3 ? Double(fix.courseDeg ?? 0) : 0))
                }
                if selected || store.devices.count <= 8 {
                    Text(device.label).font(.caption2.weight(.semibold)).lineLimit(1)
                        .padding(.horizontal, 5).padding(.vertical, 1).background(.regularMaterial, in: Capsule())
                }
            }
        }.buttonStyle(.plain)
    }

    @ViewBuilder private var selectedCard: some View {
        if let id = selectedDeviceID, let device = store.devices.first(where: { $0.id == id }) {
            let current = fix(for: device)
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    StatusDot(status: StatusClock.status(device.lastSeen))
                    Text(device.label).font(.headline).lineLimit(1)
                    Spacer()
                    IgnitionPill(on: current?.ignition ?? device.ignition)
                    Button { selectedDeviceID = nil; Task { await store.live.setFocus(nil) } } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                        .buttonStyle(.plain)
                }
                Text([StatusClock.ago(device.lastSeen), current?.speedKmh.map { "\($0) km/h" }].compactMap { $0 }.joined(separator: " · "))
                    .font(.subheadline).foregroundStyle(.secondary)
                HStack {
                    NavigationLink { VehicleDetailView(device: device) } label: { Label("Details", systemImage: "info.circle") }.buttonStyle(.bordered)
                    if let current {
                        Button { position = .region(MKCoordinateRegion(center: coordinate(current), span: .init(latitudeDelta: 0.01, longitudeDelta: 0.01))) } label: { Label("Center", systemImage: "scope") }.buttonStyle(.bordered)
                    }
                }
            }
            .padding().background(.regularMaterial)
        }
    }
}

// MARK: - Vehicle summary (top of the vehicle page, as on Android)

struct VehicleSummarySection: View {
    @Environment(AppStore.self) private var store
    let device: Device

    var body: some View {
        let fix = store.live.latest[device.id] ?? store.selectedFixes[device.id]?.last
        let status = StatusClock.status(device.lastSeen)
        Section {
            HStack(spacing: 10) {
                StatusDot(status: status)
                VStack(alignment: .leading) {
                    Text(status.title).fontWeight(.semibold)
                    Text("Last seen \(StatusClock.ago(device.lastSeen))").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                IgnitionPill(on: current?.ignition ?? device.ignition)
            }
            if let current {
                LabeledContent("Speed", value: "\(fix.speedKmh ?? 0) km/h")
                LabeledContent("Heading", value: fix.courseDeg.map { "\($0)°" } ?? "—")
                LabeledContent("Position", value: String(format: "%.5f, %.5f", fix.latitude, fix.longitude))
                Link(destination: URL(string: "http://maps.apple.com/?ll=\(fix.latitude),\(fix.longitude)&q=\(device.label.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "Vehicle")")!) {
                    Label("Open in Maps", systemImage: "map")
                }
                ShareLink(item: URL(string: "https://maps.apple.com/?ll=\(fix.latitude),\(fix.longitude)")!) { Label("Share location", systemImage: "square.and.arrow.up") }
            }
            HStack(spacing: 16) {
                Label(device.batteryLevel.map { "Battery \($0)" } ?? "Battery —", systemImage: "battery.75percent")
                Label(device.gsmLevel.map { "Signal \($0)" } ?? "Signal —", systemImage: "antenna.radiowaves.left.and.right")
            }.font(.footnote).foregroundStyle(.secondary)
            NavigationLink { NativeHistoryView() } label: { Label("History and replay", systemImage: "clock.arrow.circlepath") }
        }
    }
}
