import Foundation

struct AlertItem: Decodable, Identifiable {
    let id: Int
    let deviceId: String
    let kind: String
    let occurredAt: String
    let latitude: Double?
    let longitude: Double?
    let speedKmh: Int?
    let geofenceName: String?
    let message: String?
    enum CodingKeys: String, CodingKey {
        case id, kind, latitude, longitude, message
        case deviceId = "device_id", occurredAt = "occurred_at", speedKmh = "speed_kmh", geofenceName = "geofence_name"
    }
}
struct AlertPage: Decodable { let entries: [AlertItem] }
struct AlertUnread: Decodable { let unread: Int; let seenId: Int
    enum CodingKeys: String, CodingKey { case unread; case seenId = "seen_id" }
}
struct GeoPoint: Codable { let lat: Double; let lng: Double }
struct Geofence: Decodable, Identifiable {
    let id: Int
    let name: String
    let kind: String
    let center: GeoPoint?
    let radiusM: Double?
    let deviceIds: [String]
    enum CodingKeys: String, CodingKey { case id, name, kind, center; case radiusM = "radius_m"; case deviceIds = "device_ids" }
}
extension APIClient {
    func alerts(token: String) async throws -> AlertPage { try await request("alerts", token: token) }
    func unreadAlerts(token: String) async throws -> AlertUnread { try await request("alerts/unread", token: token) }
    func geofences(token: String) async throws -> [Geofence] { try await request("geofences", token: token) }
    func mapSettings(token: String) async throws -> [String] {
        struct Settings: Decodable { let mapsEnabled: [String]; enum CodingKeys: String, CodingKey { case mapsEnabled = "maps_enabled" } }
        let settings: Settings = try await request("map-settings", token: token)
        return settings.mapsEnabled
    }
    func users(token: String) async throws -> [User] { try await request("users", token: token) }
}
