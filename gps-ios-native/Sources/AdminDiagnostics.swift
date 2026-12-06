import SwiftUI

struct NativeLogFile: Decodable, Identifiable {
    let name: String
    let weekStart: String
    let weekEnd: String
    let packets: Bool
    let sizeBytes: Int
    let modifiedAt: String?
    var id: String { name }
    enum CodingKeys: String, CodingKey { case name, packets; case weekStart = "week_start"; case weekEnd = "week_end"; case sizeBytes = "size_bytes"; case modifiedAt = "modified_at" }
}
struct NativeLogEntry: Decodable, Identifiable {
    let line: Int
    let at: String
    let level: String?
    let source: String
    let logger: String?
    let requestId: String?
    let message: String
    let details: String?
    var id: Int { line }
    enum CodingKeys: String, CodingKey { case line, at, level, source, logger, message, details; case requestId = "request_id" }
}
struct NativeLogPage: Decodable { let name: String; let page: Int; let size: Int; let total: Int; let pages: Int; let entries: [NativeLogEntry] }
struct NativeAuditEvent: Decodable, Identifiable {
    let id: Int
    let at: String
    let actor: String
    let action: String
    let target: String?
    let detail: String?
    let ip: String?
}
struct NativeAuditPage: Decodable { let total: Int; let entries: [NativeAuditEvent] }
struct NativeEngineAuditPage: Decodable { let total: Int; let entries: [DeviceCommandInfo] }
struct NativeFailedLogin: Decodable, Identifiable {
    let username: String?
    let ip: String?
    let attempts: Int
    let lastAt: String
    var id: String { "\(username ?? "unknown")-\(ip ?? "")-\(lastAt)" }
    enum CodingKeys: String, CodingKey { case username, ip, attempts; case lastAt = "last_at" }
}

struct NativeAdminDiagnosticsView: View {
    @Environment(AppStore.self) private var store
    @State private var section = "audit"
    @State private var audit: [NativeAuditEvent] = []
    @State private var engine: [DeviceCommandInfo] = []
    @State private var failures: [NativeFailedLogin] = []
    @State private var files: [NativeLogFile] = []
    @State private var selectedFile: NativeLogFile?
    @State private var logPage: NativeLogPage?
    @State private var page = 1
    @State private var action = "all"
    @State private var level = "all"
    @State private var query = ""
    @State private var hours = "24"
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        VStack(spacing: 0) {
            Picker("Diagnostics", selection: $section) {
                Text("Audit").tag("audit")
                Text("Engine").tag("engine")
                Text("Failed logins").tag("failed")
                Text("Server logs").tag("logs")
            }.pickerStyle(.segmented).padding(.horizontal).padding(.top, 8)
            List {
                if let error { Text(error).foregroundStyle(.red) }
                switch section {
                case "audit":
                    Section("Audit filters") {
                        Picker("Action family", selection: $action) {
                            Text("All actions").tag("all")
                            Text("User changes").tag("user.")
                            Text("Sign-ins").tag("login")
                            Text("Subscriptions").tag("subscription.")
                            Text("Orders").tag("order.")
                            Text("Products").tag("product.")
                        }
                    }
                    ForEach(audit) { event in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(event.action).fontWeight(.semibold)
                            Text("\(event.actor) · \(event.at)").font(.caption).foregroundStyle(.secondary)
                            if let target = event.target { Text(target).font(.caption) }
                            if let detail = event.detail { Text(detail).font(.caption).foregroundStyle(.secondary) }
                            if let ip = event.ip { Text("IP · \(ip)").font(.caption2).foregroundStyle(.tertiary) }
                        }.padding(.vertical, 3)
                    }
                case "engine":
                    Section("Engine command history") {
                        Picker("Action", selection: $action) {
                            Text("All").tag("all"); Text("Cut").tag("cut"); Text("Restore").tag("restore")
                        }
                    }
                    ForEach(engine) { command in
                        VStack(alignment: .leading, spacing: 4) {
                            Text("\(command.action.capitalized) · \(command.status.capitalized)").fontWeight(.semibold)
                            Text("\(command.requestedAt) · \(command.command)").font(.caption).foregroundStyle(.secondary)
                            if let reply = command.reply { Text(reply).font(.caption) }
                            if let error = command.error { Text(error).font(.caption).foregroundStyle(.red) }
                        }
                    }
                case "failed":
                    Section("Time window") {
                        Picker("Look back", selection: $hours) {
                            Text("24 hours").tag("24"); Text("72 hours").tag("72"); Text("7 days").tag("168")
                        }
                    }
                    ForEach(failures) { failure in
                        VStack(alignment: .leading, spacing: 3) {
                            Text(failure.username ?? "Unknown account").fontWeight(.semibold)
                            Text("\(failure.attempts) attempt(s) · \(failure.ip ?? "Unknown IP")").font(.caption)
                            Text(failure.lastAt).font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                default:
                    if let selectedFile {
                        Section {
                            Button("Back to log files") { self.selectedFile = nil; logPage = nil }
                        }
                        Section("Search this log") {
                            Picker("Level", selection: $level) {
                                Text("All").tag("all"); Text("Error").tag("ERROR"); Text("Warning").tag("WARNING")
                            }
                            TextField("Search message text", text: $query)
                                .onSubmit { Task { await loadLogEntries(reset: true) } }
                            Button("Search") { Task { await loadLogEntries(reset: true) } }
                        }
                        ForEach(logPage?.entries ?? []) { entry in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(entry.level ?? entry.source).fontWeight(.semibold)
                                    Spacer()
                                    Text("Line \(entry.line)").font(.caption2).foregroundStyle(.secondary)
                                }
                                Text(entry.at).font(.caption2).foregroundStyle(.secondary)
                                Text(entry.message).font(.subheadline)
                                if let details = entry.details { Text(details).font(.caption).foregroundStyle(.secondary) }
                                if let requestID = entry.requestId { Text("Request · \(requestID)").font(.caption2.monospaced()).foregroundStyle(.tertiary) }
                            }.padding(.vertical, 3)
                        }
                        if let logPage, logPage.page < logPage.pages {
                            Button("Load next page") { Task { await loadLogEntries(reset: false) } }
                        }
                    } else {
                        Section("Weekly log files") {
                            ForEach(files) { file in
                                Button {
                                    selectedFile = file
                                    Task { await loadLogEntries(reset: true) }
                                } label: {
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(file.name).fontWeight(.semibold).foregroundStyle(.primary)
                                        Text("\(file.weekStart) – \(file.weekEnd) · \(ByteCountFormatter.string(fromByteCount: Int64(file.sizeBytes), countStyle: .file))")
                                            .font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                            }
                        }
                    }
                }
                if loading { ProgressView() }
            }
            .refreshable { await load() }
        }
        .navigationTitle("Admin diagnostics")
        .task { await load() }
        .onChange(of: section) { _, _ in action = "all"; Task { await load() } }
        .onChange(of: action) { _, _ in if section == "audit" || section == "engine" { Task { await load() } } }
        .onChange(of: hours) { _, _ in if section == "failed" { Task { await load() } } }
    }

    private func load() async {
        guard store.user?.isAdmin == true && !store.isViewingAs, let token = store.vault.read() else { return }
        loading = true; error = nil; defer { loading = false }
        do {
            switch section {
            case "audit":
                let q = [URLQueryItem(name: "page", value: "1"), URLQueryItem(name: "size", value: "100")]
                    + (action == "all" ? [] : [URLQueryItem(name: "action", value: action)])
                let result: NativeAuditPage = try await store.api.request("audit/events", token: token, query: q)
                audit = result.entries
            case "engine":
                var q = [URLQueryItem(name: "page", value: "1"), URLQueryItem(name: "size", value: "100")]
                if action != "all" { q.append(URLQueryItem(name: "action", value: action)) }
                let result: NativeEngineAuditPage = try await store.api.request("audit/engine", token: token, query: q)
                engine = result.entries
            case "failed":
                let result: [NativeFailedLogin] = try await store.api.request("audit/failed-logins", token: token, query: [.init(name: "hours", value: hours)])
                failures = result
            default:
                let result: [NativeLogFile] = try await store.api.request("logs", token: token)
                files = result
            }
        } catch { self.error = error.localizedDescription }
    }

    private func loadLogEntries(reset: Bool) async {
        guard let token = store.vault.read(), let selectedFile else { return }
        loading = true; error = nil; defer { loading = false }
        do {
            let nextPage = reset ? 1 : (logPage?.page ?? 1) + 1
            var q = [URLQueryItem(name: "page", value: String(nextPage)), URLQueryItem(name: "size", value: "100")]
            if level != "all" { q.append(.init(name: "level", value: level)) }
            if !query.isEmpty { q.append(.init(name: "q", value: query)) }
            let result: NativeLogPage = try await store.api.request("logs/\(selectedFile.name)/entries", token: token, query: q)
            if reset { logPage = result }
            else {
                let existing = Set(logPage?.entries.map(\.line) ?? [])
                let merged = (logPage?.entries ?? []) + result.entries.filter { !existing.contains($0.line) }
                logPage = NativeLogPage(name: result.name, page: result.page, size: result.size, total: result.total, pages: result.pages, entries: merged)
            }
        } catch { self.error = error.localizedDescription }
    }
}
