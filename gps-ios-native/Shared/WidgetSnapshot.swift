import Foundation
import ActivityKit

struct WidgetVehicleSnapshot: Codable, Identifiable {
    let deviceID: String
    let label: String
    let lastSeen: String?
    let ignition: Bool?
    let speedKmh: Int?
    let latitude: Double?
    let longitude: Double?
    var id: String { deviceID }
    enum CodingKeys: String, CodingKey {
        case label, ignition, latitude, longitude
        case deviceID = "device_id", lastSeen = "last_seen", speedKmh = "speed_kmh"
    }
}
struct WidgetFleetSnapshot: Codable {
    let generatedAt: Date
    let vehicles: [WidgetVehicleSnapshot]
}

struct FleetLiveActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        let speedKmh: Int?
        let ignition: Bool?
        let latitude: Double?
        let longitude: Double?
        let updatedAt: Date
    }
    let deviceID: String
    let vehicleName: String
}
