import SwiftUI
import Foundation

struct NativeClaimBody: Encodable { let device_id: String }
struct NativeDeleteAccountBody: Encodable { let current_password: String }
struct NativeSignupBody: Encodable {
    let username: String
    let password: String
    let full_name: String?
    let email: String?
    let mobile: String?
    let device_id: String?
    let accepted_terms: Bool
}

struct ProfileUpdateBody: Encodable {
    let full_name: String?
    let email: String?
    let mobile: String?
    let current_password: String?
    let password: String?
}

struct NativeSupportTicket: Decodable, Identifiable {
    let id: Int
    let subject: String
    let status: String
    let deviceId: String?
    let userName: String
    let lastMessage: String
    let lastMessageAt: String?
    let unread: Bool
    enum CodingKeys: String, CodingKey {
        case id, subject, status, unread
        case deviceId = "device_id", userName = "user_name"
        case lastMessage = "last_message", lastMessageAt = "last_message_at"
    }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decodeIfPresent(Int.self, forKey: .id) ?? 0
        subject = try values.decodeIfPresent(String.self, forKey: .subject) ?? ""
        status = try values.decodeIfPresent(String.self, forKey: .status) ?? "open"
        deviceId = try values.decodeIfPresent(String.self, forKey: .deviceId)
        userName = try values.decodeIfPresent(String.self, forKey: .userName) ?? ""
        lastMessage = try values.decodeIfPresent(String.self, forKey: .lastMessage) ?? ""
        lastMessageAt = try values.decodeIfPresent(String.self, forKey: .lastMessageAt)
        unread = try values.decodeIfPresent(Bool.self, forKey: .unread) ?? false
    }
}

struct NativeSupportMessage: Decodable, Identifiable {
    let id: Int
    let authorRole: String
    let authorName: String
    let body: String
    let createdAt: String?
    enum CodingKeys: String, CodingKey {
        case id, body
        case authorRole = "author_role", authorName = "author_name", createdAt = "created_at"
    }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decodeIfPresent(Int.self, forKey: .id) ?? 0
        authorRole = try values.decodeIfPresent(String.self, forKey: .authorRole) ?? "customer"
        authorName = try values.decodeIfPresent(String.self, forKey: .authorName) ?? ""
        body = try values.decodeIfPresent(String.self, forKey: .body) ?? ""
        createdAt = try values.decodeIfPresent(String.self, forKey: .createdAt)
    }
}

struct NativeSupportDetail: Decodable {
    let id: Int
    let subject: String
    let status: String
    let appVersion: String?
    let messages: [NativeSupportMessage]
    enum CodingKeys: String, CodingKey {
        case id, subject, status, messages
        case appVersion = "app_version"
    }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decodeIfPresent(Int.self, forKey: .id) ?? 0
        subject = try values.decodeIfPresent(String.self, forKey: .subject) ?? ""
        status = try values.decodeIfPresent(String.self, forKey: .status) ?? "open"
        appVersion = try values.decodeIfPresent(String.self, forKey: .appVersion)
        messages = try values.decodeIfPresent([NativeSupportMessage].self, forKey: .messages) ?? []
    }
}

struct NativeSupportCreate: Encodable {
    let subject: String
    let message: String
    let device_id: String?
    let app_version: String
}
struct NativeSupportReply: Encodable { let body: String }
struct NativeSupportStatus: Encodable { let status: String }

struct NativeAccountView: View {
    @Environment(AppStore.self) private var store
    @State private var name = ""
    @State private var email = ""
    @State private var mobile = ""
    @State private var currentPassword = ""
    @State private var newPassword = ""
    @State private var message: String?
    @State private var saving = false
    @State private var claimID = ""
    @State private var claimMessage: String?
    @State private var deletePassword = ""
    @State private var confirmDelete = false
    @State private var deleting = false

    var body: some View {
        Form {
            Section("Profile") {
                TextField("Full name", text: $name)
                TextField("Email", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                TextField("Mobile", text: $mobile).keyboardType(.phonePad)
            }
            Section("Change password") {
                SecureField("Current password", text: $currentPassword)
                SecureField("New password", text: $newPassword)
                Text("Leave both password fields blank to update only your profile.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if let message { Text(message).foregroundStyle(.secondary) }
            Button {
                Task { await save() }
            } label: {
                if saving { ProgressView() } else { Text("Save profile") }
            }
            .disabled(saving || (!currentPassword.isEmpty != !newPassword.isEmpty) || (newPassword.isEmpty != currentPassword.isEmpty))
            Section("Add another vehicle") {
                TextField("Tracker IMEI", text: $claimID).keyboardType(.numberPad)
                if let claimMessage { Text(claimMessage).foregroundStyle(.secondary) }
                Button("Claim tracker") { Task { await claim() } }.disabled(claimID.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            if store.user?.isAdmin == false && !store.isViewingAs {
                Section("Delete account") {
                    Text("Permanently removes your account and associated account data. This action cannot be undone.")
                        .font(.footnote).foregroundStyle(.secondary)
                    SecureField("Current password", text: $deletePassword)
                    Button("Delete my account", role: .destructive) { confirmDelete = true }
                        .disabled(deletePassword.isEmpty || deleting)
                }
            }
        }
        .alert("Delete your account permanently?", isPresented: $confirmDelete) {
            Button("Cancel", role: .cancel) {}
            Button("Delete permanently", role: .destructive) { Task { await deleteAccount() } }
        } message: {
            Text("This cannot be undone. Your account and associated records will be removed according to the service's retention rules.")
        }
        .navigationTitle("My account")
        .disabled(!store.canMutate)
        .onAppear {
            name = store.user?.fullName ?? ""
            email = store.user?.email ?? ""
            mobile = store.user?.mobile ?? ""
        }
    }

    private func claim() async {
        guard let token = store.vault.read() else { return }
        do {
            let device: Device = try await store.api.send("devices/claim", method: "POST", token: token, body: NativeClaimBody(device_id: claimID.trimmingCharacters(in: .whitespaces)))
            claimMessage = "\(device.label) added successfully."
            claimID = ""
            await store.refreshFleet()
        } catch { claimMessage = error.localizedDescription }
    }

    private func deleteAccount() async {
        guard let token = store.vault.read() else { return }
        deleting = true; defer { deleting = false }
        do {
            try await store.api.deleteNoContent("auth/me", token: token, body: NativeDeleteAccountBody(current_password: deletePassword))
            store.signOut()
        } catch { message = error.localizedDescription }
    }

    private func save() async {
        guard let token = store.vault.read() else { return }
        saving = true; message = nil
        defer { saving = false }
        do {
            let body = ProfileUpdateBody(
                full_name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                mobile: mobile.trimmingCharacters(in: .whitespacesAndNewlines),
                current_password: currentPassword.isEmpty ? nil : currentPassword,
                password: newPassword.isEmpty ? nil : newPassword
            )
            let user: User = try await store.api.send("auth/me", method: "PATCH", token: token, body: body)
            if !newPassword.isEmpty {
                store.signOut()
            } else {
                store.replaceUser(user)
                message = "Profile updated."
            }
            currentPassword = ""; newPassword = ""
        } catch { message = error.localizedDescription }
    }
}

struct NativeSupportView: View {
    @Environment(AppStore.self) private var store
    @State private var tickets: [NativeSupportTicket] = []
    @State private var subject = ""
    @State private var firstMessage = ""
    @State private var showComposer = false
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(tickets) { ticket in
                NavigationLink {
                    NativeSupportThreadView(ticketID: ticket.id)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(ticket.subject).fontWeight(.semibold)
                            Spacer()
                            Text(ticket.status.capitalized).font(.caption).foregroundStyle(ticket.status == "open" ? .green : .secondary)
                        }
                        Text(ticket.lastMessage).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                        Text(ticket.lastMessageAt ?? "").font(.caption2).foregroundStyle(.tertiary)
                    }.padding(.vertical, 3)
                }
            }
            if tickets.isEmpty && !loading { ContentUnavailableView("No support tickets", systemImage: "bubble.left.and.bubble.right") }
        }
        .navigationTitle("Support")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                if store.canMutate { Button { showComposer = true } label: { Image(systemName: "plus") } }
            }
        }
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $showComposer) {
            NavigationStack {
                Form {
                    TextField("Subject", text: $subject)
                    TextEditor(text: $firstMessage).frame(minHeight: 120)
                }
                .navigationTitle("New support ticket")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showComposer = false } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Send") { Task { await create() } }.disabled(subject.trimmingCharacters(in: .whitespaces).isEmpty || firstMessage.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
        }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        loading = true; defer { loading = false }
        do { tickets = try await store.api.request("support/tickets", token: token) }
        catch { self.error = error.localizedDescription }
    }

    private func create() async {
        guard let token = store.vault.read() else { return }
        struct Body: Encodable { let subject: String; let message: String; let app_version: String }
        do {
            let _: NativeSupportDetail = try await store.api.send(
                "support/tickets", method: "POST", token: token,
                body: Body(subject: subject, message: firstMessage, app_version: "ios-native")
            )
            subject = ""; firstMessage = ""; showComposer = false
            await load()
        } catch { self.error = error.localizedDescription }
    }
}

struct NativeSupportThreadView: View {
    @Environment(AppStore.self) private var store
    let ticketID: Int
    @State private var detail: NativeSupportDetail?
    @State private var reply = ""
    @State private var error: String?
    @State private var sending = false

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            if let detail {
                Section("Conversation") {
                    ForEach(detail.messages) { message in
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Text(message.authorName).fontWeight(.semibold)
                                Spacer()
                                Text(message.createdAt ?? "").font(.caption2).foregroundStyle(.secondary)
                            }
                            Text(message.body).textSelection(.enabled)
                        }.padding(.vertical, 4)
                    }
                }
                Section("Reply") {
                    TextEditor(text: $reply).frame(minHeight: 100)
                    if store.canMutate {
                        Button("Send reply") { Task { await sendReply() } }.disabled(reply.trimmingCharacters(in: .whitespaces).isEmpty || sending || detail.status == "closed")
                        Button(detail.status == "open" ? "Close ticket" : "Reopen ticket") { Task { await toggleStatus() } }
                    }
                }
            } else { ProgressView("Loading conversation…") }
        }
        .navigationTitle(detail?.subject ?? "Support ticket")
        .task { await load() }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        do { detail = try await store.api.request("support/tickets/\(ticketID)", token: token) }
        catch { self.error = error.localizedDescription }
    }
    private func sendReply() async {
        guard let token = store.vault.read() else { return }
        sending = true; defer { sending = false }
        do {
            let _: NativeSupportMessage = try await store.api.send(
                "support/tickets/\(ticketID)/messages", method: "POST", token: token,
                body: NativeSupportReply(body: reply)
            )
            reply = ""; await load()
        } catch { self.error = error.localizedDescription }
    }
    private func toggleStatus() async {
        guard let token = store.vault.read(), let detail else { return }
        do {
            let _: NativeSupportDetail = try await store.api.send(
                "support/tickets/\(ticketID)", method: "PATCH", token: token,
                body: NativeSupportStatus(status: detail.status == "open" ? "closed" : "open")
            )
            await load()
        } catch { self.error = error.localizedDescription }
    }
}
