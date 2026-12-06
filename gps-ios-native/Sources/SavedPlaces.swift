import SwiftUI

struct NativeSavedPlace: Decodable, Identifiable {
    let id: Int
    let name: String
    let latitude: Double
    let longitude: Double
    let radiusM: Int
    let shared: Bool
    let ownerId: Int
    enum CodingKeys: String, CodingKey {
        case id, name, latitude, longitude, shared
        case radiusM = "radius_m", ownerId = "owner_id"
    }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(Int.self, forKey: .id)
        name = try values.decode(String.self, forKey: .name)
        latitude = try values.decode(Double.self, forKey: .latitude)
        longitude = try values.decode(Double.self, forKey: .longitude)
        radiusM = try values.decodeIfPresent(Int.self, forKey: .radiusM) ?? 150
        shared = try values.decodeIfPresent(Bool.self, forKey: .shared) ?? false
        ownerId = try values.decodeIfPresent(Int.self, forKey: .ownerId) ?? 0
    }
}
struct NativeSavedPlaceWrite: Encodable {
    let name: String
    let latitude: Double
    let longitude: Double
    let radius_m: Int
    let shared: Bool
}

struct NativeSavedPlacesView: View {
    @Environment(AppStore.self) private var store
    @State private var places: [NativeSavedPlace] = []
    @State private var creating = false
    @State private var error: String?

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(places) { place in
                NavigationLink {
                    NativeSavedPlaceEditor(place: place) { updated in
                        if let index = places.firstIndex(where: { $0.id == updated.id }) { places[index] = updated }
                    } onDelete: { places.removeAll { $0.id == place.id } }
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        HStack {
                            Text(place.name).fontWeight(.semibold)
                            if place.shared { Text("Shared").font(.caption2).foregroundStyle(.tint) }
                        }
                        Text(String(format: "%.5f, %.5f · %dm", place.latitude, place.longitude, Int(place.radiusM)))
                            .font(.caption.monospaced()).foregroundStyle(.secondary)
                    }
                }
            }
            if places.isEmpty { ContentUnavailableView("No saved places", systemImage: "mappin.and.ellipse") }
        }
        .navigationTitle("Saved places")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { if store.canMutate { Button { creating = true } label: { Image(systemName: "plus") } } } }
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $creating) {
            NavigationStack {
                NativeSavedPlaceEditor(place: nil) { created in places.insert(created, at: 0) } onDelete: {}
            }
        }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        do { places = try await store.api.request("saved-places", token: token) }
        catch { self.error = error.localizedDescription }
    }
}

struct NativeSavedPlaceEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let place: NativeSavedPlace?
    let onSaved: (NativeSavedPlace) -> Void
    let onDelete: () -> Void
    @State private var name = ""
    @State private var latitude = ""
    @State private var longitude = ""
    @State private var radius = "100"
    @State private var shared = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Form {
            Section("Place") {
                TextField("Name", text: $name)
                TextField("Latitude", text: $latitude).keyboardType(.decimalPad)
                TextField("Longitude", text: $longitude).keyboardType(.decimalPad)
                TextField("Radius in meters", text: $radius).keyboardType(.numberPad)
                if store.user?.isAdmin == true && !store.isViewingAs { Toggle("Share with all accounts", isOn: $shared) }
            }
            if let error { Text(error).foregroundStyle(.red) }
            if place != nil && store.canMutate {
                Section { Button("Delete saved place", role: .destructive) { Task { await delete() } }.disabled(busy) }
            }
        }
        .navigationTitle(place == nil ? "New saved place" : "Edit saved place")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) { if store.canMutate { Button("Save") { Task { await save() } }.disabled(busy || name.isEmpty) } }
        }
        .disabled(!store.canMutate)
        .onAppear {
            guard let place else { return }
            name = place.name; latitude = String(place.latitude); longitude = String(place.longitude)
            radius = String(Int(place.radiusM)); shared = place.shared
        }
    }

    private func save() async {
        guard let token = store.vault.read() else { return }
        guard let lat = Double(latitude), (-90...90).contains(lat),
              let lng = Double(longitude), (-180...180).contains(lng),
              let radiusValue = Int(radius), radiusValue > 0 else {
            error = "Enter valid coordinates and a positive radius."; return
        }
        busy = true; error = nil; defer { busy = false }
        do {
            let body = NativeSavedPlaceWrite(name: name.trimmingCharacters(in: .whitespacesAndNewlines), latitude: lat, longitude: lng, radius_m: radiusValue, shared: store.user?.isAdmin == true && !store.isViewingAs && shared)
            let saved: NativeSavedPlace
            if let place {
                saved = try await store.api.send("saved-places/\(place.id)", method: "PUT", token: token, body: body)
            } else {
                saved = try await store.api.send("saved-places", method: "POST", token: token, body: body)
            }
            onSaved(saved); dismiss()
        } catch { self.error = error.localizedDescription }
    }

    private func delete() async {
        guard let place, let token = store.vault.read() else { return }
        busy = true; defer { busy = false }
        do {
            try await store.api.deleteNoContent("saved-places/\(place.id)", token: token)
            onDelete(); dismiss()
        } catch { self.error = error.localizedDescription }
    }
}
