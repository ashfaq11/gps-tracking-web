import SwiftUI
import MapKit

struct NativeGeofence: Decodable, Identifiable {
    let id: Int
    let name: String
    let kind: String
    let vertices: [GeoPoint]?
    let center: GeoPoint?
    let radiusM: Double?
    let deviceIds: [String]
    let alertOnExit: Bool
    let alertOnEnter: Bool
    enum CodingKeys: String, CodingKey {
        case id, name, kind, vertices, center
        case radiusM = "radius_m", deviceIds = "device_ids"
        case alertOnExit = "alert_on_exit", alertOnEnter = "alert_on_enter"
    }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(Int.self, forKey: .id)
        name = try values.decode(String.self, forKey: .name)
        kind = try values.decodeIfPresent(String.self, forKey: .kind) ?? "circle"
        vertices = try values.decodeIfPresent([GeoPoint].self, forKey: .vertices)
        center = try values.decodeIfPresent(GeoPoint.self, forKey: .center)
        radiusM = try values.decodeIfPresent(Double.self, forKey: .radiusM)
        deviceIds = try values.decodeIfPresent([String].self, forKey: .deviceIds) ?? []
        alertOnExit = try values.decodeIfPresent(Bool.self, forKey: .alertOnExit) ?? true
        alertOnEnter = try values.decodeIfPresent(Bool.self, forKey: .alertOnEnter) ?? false
    }
}
struct NativeGeofenceWrite: Encodable {
    let name: String
    let kind: String
    let vertices: [GeoPoint]?
    let center: GeoPoint?
    let radius_m: Double?
    let device_ids: [String]
    let alert_on_exit: Bool
    let alert_on_enter: Bool
}

struct NativeGeofenceManagerView: View {
    @Environment(AppStore.self) private var store
    @State private var geofences: [NativeGeofence] = []
    @State private var editing: NativeGeofence?
    @State private var creating = false
    @State private var error: String?

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(geofences) { fence in
                NavigationLink {
                    NativeGeofenceEditor(fence: fence) { saved in
                        if let index = geofences.firstIndex(where: { $0.id == saved.id }) { geofences[index] = saved }
                    } onDelete: {
                        geofences.removeAll { $0.id == fence.id }
                    }
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(fence.name).fontWeight(.semibold)
                        Text(fence.kind.capitalized + (fence.radiusM.map { " · \(Int($0)) m" } ?? ""))
                            .font(.caption).foregroundStyle(.secondary)
                        Text("\(fence.deviceIds.count) assigned vehicle(s) · Enter \(fence.alertOnEnter ? "on" : "off") · Exit \(fence.alertOnExit ? "on" : "off")")
                            .font(.caption2).foregroundStyle(.secondary)
                    }.padding(.vertical, 3)
                }
            }
            if geofences.isEmpty { ContentUnavailableView("No geofences", systemImage: "mappin.and.ellipse") }
        }
        .navigationTitle("Geofences")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { if store.canMutate { Button { creating = true } label: { Image(systemName: "plus") } } } }
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $creating) {
            NavigationStack {
                NativeGeofenceEditor(fence: nil) { saved in geofences.insert(saved, at: 0) } onDelete: {}
            }
        }
    }

    private func load() async {
        guard store.user?.canUseGeofences == true, let token = store.vault.read() else { return }
        do { geofences = try await store.api.request("geofences", token: token) }
        catch { self.error = error.localizedDescription }
    }
}

struct NativeGeofenceEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let fence: NativeGeofence?
    let onSaved: (NativeGeofence) -> Void
    let onDelete: () -> Void

    @State private var name = ""
    @State private var kind = "circle"
    @State private var latitude = ""
    @State private var longitude = ""
    @State private var radius = "250"
    @State private var polygonText = ""
    @State private var drawnPoints: [GeoPoint] = []
    @State private var mapPosition: MapCameraPosition = .automatic
    @State private var selectedDevices = Set<String>()
    @State private var alertEnter = true
    @State private var alertExit = true
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        Form {
            Section("Geofence") {
                TextField("Name", text: $name)
                Picker("Shape", selection: $kind) {
                    Text("Circle").tag("circle")
                    Text("Polygon").tag("polygon")
                }
            }
            Section("Draw on map") {
                MapReader { proxy in
                    Map(position: $mapPosition) {
                        if kind == "circle", let lat = Double(latitude), let lng = Double(longitude) {
                            Annotation("Center", coordinate: CLLocationCoordinate2D(latitude: lat, longitude: lng)) {
                                Image(systemName: "scope").font(.title).foregroundStyle(.red)
                            }
                        }
                        ForEach(Array(drawnPoints.enumerated()), id: \.offset) { index, point in
                            Annotation("\(index + 1)", coordinate: CLLocationCoordinate2D(latitude: point.lat, longitude: point.lng)) {
                                Text("\(index + 1)").font(.caption.bold()).padding(7).background(.blue, in: Circle()).foregroundStyle(.white)
                            }
                        }
                    }
                    .frame(height: 260)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .onTapGesture { point in
                        guard let coordinate = proxy.convert(point, from: .local) else { return }
                        let geo = GeoPoint(lat: coordinate.latitude, lng: coordinate.longitude)
                        if kind == "circle" {
                            latitude = String(geo.lat); longitude = String(geo.lng)
                        } else {
                            drawnPoints.append(geo)
                            polygonText = drawnPoints.map { "\($0.lat),\($0.lng)" }.joined(separator: "\n")
                        }
                    }
                }
                Text(kind == "circle" ? "Tap the map to place the circle center." : "Tap the map to add polygon vertices. Add at least three points.")
                    .font(.footnote).foregroundStyle(.secondary)
                if kind == "polygon" && !drawnPoints.isEmpty {
                    Button("Undo last vertex") {
                        drawnPoints.removeLast()
                        polygonText = drawnPoints.map { "\($0.lat),\($0.lng)" }.joined(separator: "\n")
                    }
                }
            }
            if kind == "circle" {
                Section("Circle center") {
                    TextField("Latitude", text: $latitude).keyboardType(.decimalPad)
                    TextField("Longitude", text: $longitude).keyboardType(.decimalPad)
                    TextField("Radius in meters", text: $radius).keyboardType(.numberPad)
                }
            } else {
                Section("Polygon vertices") {
                    TextEditor(text: $polygonText).frame(minHeight: 120)
                    Text("Enter one latitude,longitude pair per line. Use at least three points; the server closes the polygon.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            Section("Vehicles") {
                ForEach(store.devices) { device in
                    Toggle(device.label, isOn: Binding(
                        get: { selectedDevices.contains(device.id) },
                        set: { if $0 { selectedDevices.insert(device.id) } else { selectedDevices.remove(device.id) } }
                    ))
                }
            }
            Section("Alerts") {
                Toggle("Alert on entry", isOn: $alertEnter)
                Toggle("Alert on exit", isOn: $alertExit)
            }
            if let error { Text(error).foregroundStyle(.red) }
            if fence != nil {
                if store.canMutate {
                    Section {
                        Button("Delete geofence", role: .destructive) { Task { await delete() } }.disabled(saving)
                    }
                }
            }
        }
        .navigationTitle(fence == nil ? "New geofence" : "Edit geofence")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                if store.canMutate { Button("Save") { Task { await save() } }.disabled(saving || name.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
        }
        .disabled(!store.canMutate)
        .onAppear { populate() }
    }

    private func populate() {
        guard let fence else { return }
        name = fence.name; kind = fence.kind
        if let center = fence.center { latitude = String(center.lat); longitude = String(center.lng) }
        if let radiusM = fence.radiusM { radius = String(Int(radiusM)) }
        polygonText = (fence.vertices ?? []).map { "\($0.lat),\($0.lng)" }.joined(separator: "\n")
        drawnPoints = fence.vertices ?? []
        if let center = fence.center {
            mapPosition = .region(MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: center.lat, longitude: center.lng), span: MKCoordinateSpan(latitudeDelta: 0.02, longitudeDelta: 0.02)))
        } else if let first = fence.vertices?.first {
            mapPosition = .region(MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: first.lat, longitude: first.lng), span: MKCoordinateSpan(latitudeDelta: 0.03, longitudeDelta: 0.03)))
        } else if let fix = store.devices.first.flatMap({ store.live.latest[$0.id] }) {
            mapPosition = .region(MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: fix.latitude, longitude: fix.longitude), span: MKCoordinateSpan(latitudeDelta: 0.03, longitudeDelta: 0.03)))
        }
        selectedDevices = Set(fence.deviceIds)
        alertEnter = fence.alertOnEnter; alertExit = fence.alertOnExit
    }

    private func save() async {
        guard let token = store.vault.read() else { return }
        saving = true; error = nil; defer { saving = false }
        let center: GeoPoint?
        let vertices: [GeoPoint]?
        let radiusValue: Double?
        if kind == "circle" {
            guard let lat = Double(latitude), let lng = Double(longitude), (-90...90).contains(lat), (-180...180).contains(lng),
                  let r = Double(radius), r > 0 else { error = "Enter valid center coordinates and a positive radius."; return }
            center = GeoPoint(lat: lat, lng: lng); vertices = nil; radiusValue = r
        } else {
            let points = polygonText.split(whereSeparator: \.isNewline).compactMap { line -> GeoPoint? in
                let parts = line.split(separator: ",", omittingEmptySubsequences: false)
                guard parts.count == 2, let lat = Double(parts[0].trimmingCharacters(in: .whitespaces)), let lng = Double(parts[1].trimmingCharacters(in: .whitespaces)), (-90...90).contains(lat), (-180...180).contains(lng) else { return nil }
                return GeoPoint(lat: lat, lng: lng)
            }
            let finalPoints = drawnPoints.count >= 3 ? drawnPoints : points
            guard finalPoints.count >= 3 else { error = "A polygon needs at least three valid latitude,longitude points."; return }
            center = nil; vertices = finalPoints; radiusValue = nil
        }
        let body = NativeGeofenceWrite(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines), kind: kind,
            vertices: vertices, center: center, radius_m: radiusValue,
            device_ids: selectedDevices.sorted(), alert_on_exit: alertExit, alert_on_enter: alertEnter
        )
        do {
            let saved: NativeGeofence
            if let fence {
                saved = try await store.api.send("geofences/\(fence.id)", method: "PATCH", token: token, body: body)
            } else {
                saved = try await store.api.send("geofences", method: "POST", token: token, body: body)
            }
            onSaved(saved); dismiss()
        } catch { self.error = error.localizedDescription }
    }

    private func delete() async {
        guard let fence, let token = store.vault.read() else { return }
        saving = true; defer { saving = false }
        do {
            try await store.api.deleteNoContent("geofences/\(fence.id)", token: token)
            onDelete(); dismiss()
        } catch { self.error = error.localizedDescription }
    }
}
