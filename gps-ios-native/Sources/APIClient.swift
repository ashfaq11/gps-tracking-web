import Foundation
import Security
import Observation

enum APIError: LocalizedError {
    case invalidURL, invalidResponse, unauthorized, server(String), transport(String)
    var errorDescription: String? {
        switch self {
        case .invalidURL: "The API URL is invalid."
        case .invalidResponse: "The server returned an invalid response."
        case .unauthorized: "Your session has expired. Please sign in again."
        case .server(let message), .transport(let message): message
        }
    }
}

@MainActor @Observable
final class TokenVault {
    private let key = "com.gpstracking.ios.session"
    private let originalKey = "com.gpstracking.ios.view-as-original"
    func read() -> String? {
        var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: key, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    func readOriginal() -> String? {
        var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: originalKey, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    func writeOriginal(_ token: String) {
        let data = Data(token.utf8)
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: originalKey]
        SecItemDelete(query as CFDictionary)
        var item = query
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }
    func clearOriginal() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: originalKey] as CFDictionary)
    }
    func write(_ token: String) {
        let data = Data(token.utf8)
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: key]
        SecItemDelete(query as CFDictionary)
        var item = query
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }
    func clear() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: key] as CFDictionary)
        clearOriginal()
    }
}

struct LoginRequest: Encodable { let username: String; let password: String }
struct LoginResponse: Decodable { let token: String; let user: User }
struct User: Decodable, Identifiable {
    let id: Int
    let username: String
    let fullName: String?
    let email: String?
    let mobile: String?
    let role: String
    let isActive: Bool
    let geofenceEnabled: Bool
    let drivingEnabled: Bool
    let engineHoursEnabled: Bool
    let haltsEnabled: Bool
    let disabledFeatures: [String]
    let devices: [String]
    enum CodingKeys: String, CodingKey {
        case id, username, email, mobile, role
        case fullName = "full_name", isActive = "is_active", geofenceEnabled = "geofence_enabled"
        case drivingEnabled = "driving_enabled", engineHoursEnabled = "engine_hours_enabled"
        case haltsEnabled = "halts_enabled", disabledFeatures = "disabled_features", devices
    }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(Int.self, forKey: .id)
        username = try values.decode(String.self, forKey: .username)
        fullName = try values.decodeIfPresent(String.self, forKey: .fullName)
        email = try values.decodeIfPresent(String.self, forKey: .email)
        mobile = try values.decodeIfPresent(String.self, forKey: .mobile)
        role = try values.decode(String.self, forKey: .role)
        isActive = try values.decodeIfPresent(Bool.self, forKey: .isActive) ?? true
        geofenceEnabled = try values.decodeIfPresent(Bool.self, forKey: .geofenceEnabled) ?? false
        drivingEnabled = try values.decodeIfPresent(Bool.self, forKey: .drivingEnabled) ?? false
        engineHoursEnabled = try values.decodeIfPresent(Bool.self, forKey: .engineHoursEnabled) ?? false
        haltsEnabled = try values.decodeIfPresent(Bool.self, forKey: .haltsEnabled) ?? false
        disabledFeatures = try values.decodeIfPresent([String].self, forKey: .disabledFeatures) ?? []
        devices = try values.decodeIfPresent([String].self, forKey: .devices) ?? []
    }
    var isAdmin: Bool { role == "admin" }
    var isReadOnly: Bool { role == "viewer" }
    var displayName: String { fullName?.isEmpty == false ? fullName! : username }
    func hasFeature(_ name: String) -> Bool { isAdmin || !disabledFeatures.contains(name) }
    var canUseGeofences: Bool { isAdmin || geofenceEnabled }
    var canUseDriving: Bool { isAdmin || drivingEnabled }
    var canUseEngineHours: Bool { isAdmin || engineHoursEnabled }
    var canUseHalts: Bool { isAdmin || haltsEnabled }
}
struct Device: Decodable, Identifiable {
    let deviceId: String
    let name: String?
    let icon: String?
    let lastSeen: String?
    let fixCount: Int?
    let ignition: Bool?
    let batteryLevel: Int?
    let gsmLevel: Int?
    let subscriptionStatus: String?
    let subscriptionEndDate: String?
    let simExpiryDate: String?
    let ownerUsername: String?
    enum CodingKeys: String, CodingKey {
        case name, icon, ignition
        case subscriptionEndDate = "subscription_end_date", simExpiryDate = "sim_expiry_date", ownerUsername = "owner_username"
        case deviceId = "device_id", lastSeen = "last_seen", fixCount = "fix_count"
        case batteryLevel = "battery_level", gsmLevel = "gsm_level", subscriptionStatus = "subscription_status"
    }
    var id: String { deviceId }
    var label: String { name?.isEmpty == false ? name! : deviceId }
}
struct Fix: Decodable, Identifiable {
    let id: Int
    let deviceId: String
    let latitude: Double
    let longitude: Double
    let speedKmh: Int?
    let courseDeg: Int?
    let fixedAt: String?
    let receivedAt: String
    let ignition: Bool?
    enum CodingKeys: String, CodingKey {
        case id, latitude, longitude, ignition
        case deviceId = "device_id", speedKmh = "speed_kmh", courseDeg = "course_deg"
        case fixedAt = "fixed_at", receivedAt = "received_at"
    }
}
struct StatsSummary: Decodable {
    let devicesTotal: Int
    let devicesActive: Int
    let fixesTotal: Int
    let fixesRecent: Int
    enum CodingKeys: String, CodingKey {
        case devicesTotal = "devices_total", devicesActive = "devices_active"
        case fixesTotal = "fixes_total", fixesRecent = "fixes_recent"
    }
}
struct TripReport: Decodable {
    struct Totals: Decodable { let devices: Int; let distanceKm: Double; let haltCount: Int
        enum CodingKeys: String, CodingKey { case devices, distanceKm = "distance_km", haltCount = "halt_count" }
    }
    let since: String
    let until: String
    let totals: Totals
}

@MainActor final class APIClient: @unchecked Sendable {
    let baseURL: URL
    let session: URLSession
    init(baseURL: URL, session: URLSession = .shared) { self.baseURL = baseURL; self.session = session }
    private var decoder: JSONDecoder { JSONDecoder() }
    func request<T: Decodable>(_ path: String, token: String? = nil, query: [URLQueryItem] = []) async throws -> T {
        try await send(path, method: "GET", token: token, query: query, body: Optional<String>.none)
    }
    func send<T: Decodable, Body: Encodable>(_ path: String, method: String, token: String? = nil, query: [URLQueryItem] = [], body: Body?) async throws -> T {
        var components = URLComponents(url: baseURL.appending(path: "api/v1/\(path)"), resolvingAgainstBaseURL: false)
        if !query.isEmpty { components?.queryItems = query }
        guard let url = components?.url else { throw APIError.invalidURL }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse }
            if http.statusCode == 401 { throw APIError.unauthorized }
            guard (200..<300).contains(http.statusCode) else {
                let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"] as? String
                throw APIError.server(detail ?? "Request failed (HTTP \(http.statusCode)).")
            }
            return try decoder.decode(T.self, from: data)
        } catch let error as APIError { throw error }
        catch { throw APIError.transport(error.localizedDescription) }
    }
    func deleteNoContent(_ path: String, token: String) async throws {
        guard let url = URL(string: "api/v1/\(path)", relativeTo: baseURL)?.absoluteURL else { throw APIError.invalidURL }
        var request = URLRequest(url: url)
        request.httpMethod = "DELETE"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse }
            if http.statusCode == 401 { throw APIError.unauthorized }
            guard (200..<300).contains(http.statusCode) else {
                let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"] as? String
                throw APIError.server(detail ?? "Request failed (HTTP \(http.statusCode)).")
            }
        } catch let error as APIError { throw error }
        catch { throw APIError.transport(error.localizedDescription) }
    }

    func deleteNoContent<Body: Encodable>(_ path: String, token: String, body: Body) async throws {
        guard let url = URL(string: "api/v1/\\(path)", relativeTo: baseURL)?.absoluteURL else { throw APIError.invalidURL }
        var request = URLRequest(url: url)
        request.httpMethod = "DELETE"
        request.setValue("Bearer \\(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse }
            if http.statusCode == 401 { throw APIError.unauthorized }
            guard (200..<300).contains(http.statusCode) else {
                let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"] as? String
                throw APIError.server(detail ?? "Request failed (HTTP \\(http.statusCode)).")
            }
        } catch let error as APIError { throw error }
        catch { throw APIError.transport(error.localizedDescription) }
    }

    func login(username: String, password: String) async throws -> LoginResponse {
        try await send("auth/login", method: "POST", body: LoginRequest(username: username, password: password))
    }
    func me(token: String) async throws -> User { try await request("auth/me", token: token) }
    func devices(token: String) async throws -> [Device] { try await request("devices", token: token) }
    func latestAll(token: String) async throws -> [String: Fix] { try await request("devices/latest", token: token) }
    func downloadCSV(_ path: String, token: String, query: [URLQueryItem]) async throws -> Data {
        var components = URLComponents(url: baseURL.appending(path: "api/v1/\(path)"), resolvingAgainstBaseURL: false)
        components?.queryItems = query
        guard let url = components?.url else { throw APIError.invalidURL }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("text/csv", forHTTPHeaderField: "Accept")
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse }
            if http.statusCode == 401 { throw APIError.unauthorized }
            guard (200..<300).contains(http.statusCode) else {
                let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"] as? String
                throw APIError.server(detail ?? "CSV export failed (HTTP \(http.statusCode)).")
            }
            return data
        } catch let error as APIError { throw error }
        catch { throw APIError.transport(error.localizedDescription) }
    }


    func locations(token: String, deviceID: String, since: Date? = nil, until: Date? = nil) async throws -> [Fix] {
        let iso = ISO8601DateFormatter()
        let pageSize = 1_000
        var upper = until
        var all: [Fix] = []
        for _ in 0..<50 {
            var query: [URLQueryItem] = [.init(name: "limit", value: String(pageSize))]
            if let since { query.append(.init(name: "since", value: iso.string(from: since))) }
            if let upper { query.append(.init(name: "until", value: iso.string(from: upper))) }
            if since != nil { query.append(.init(name: "by", value: "fix")) }
            let page: [Fix] = try await request("devices/\(deviceID)/locations", token: token, query: query)
            all.append(contentsOf: page)
            if page.count < pageSize { break }
            guard let oldest = page.last else { break }
            let nextTime = since == nil ? oldest.receivedAt : (oldest.fixedAt ?? oldest.receivedAt)
            guard let next = iso.date(from: nextTime), next != upper else { break }
            upper = next
        }
        return Dictionary(grouping: all, by: \.id).compactMap { $0.value.first }
            .sorted { ($0.fixedAt ?? $0.receivedAt) < ($1.fixedAt ?? $1.receivedAt) }
    }
    func tripReport(token: String, since: Date, until: Date) async throws -> TripReport {
        let iso = ISO8601DateFormatter()
        return try await request("stats/report", token: token, query: [.init(name: "since", value: iso.string(from: since)), .init(name: "until", value: iso.string(from: until))])
    }
}
