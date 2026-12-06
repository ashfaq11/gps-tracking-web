import SwiftUI

struct NativeProduct: Decodable, Identifiable {
    let id: Int
    let name: String
    let description: String?
    let price: Double
    let active: Bool
    enum CodingKeys: String, CodingKey { case id, name, description, price, active }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(Int.self, forKey: .id)
        name = try values.decode(String.self, forKey: .name)
        description = try values.decodeIfPresent(String.self, forKey: .description)
        price = try values.decode(Double.self, forKey: .price)
        active = try values.decodeIfPresent(Bool.self, forKey: .active) ?? true
    }
}
struct NativeProductWrite: Encodable {
    let name: String
    let description: String?
    let price: Double
    let active: Bool
}
struct NativeOrder: Decodable, Identifiable {
    let id: Int
    let username: String?
    let productName: String
    let unitPrice: Double
    let quantity: Int
    let total: Double
    let contactName: String
    let phone: String
    let address: String
    let city: String
    let state: String?
    let pincode: String
    let notes: String?
    let status: String
    let tracking: String?
    let adminNote: String?
    let deviceIds: [String]
    let createdAt: String
    enum CodingKeys: String, CodingKey {
        case id, username, quantity, total, phone, address, city, state, pincode, notes, status, tracking
        case productName = "product_name", unitPrice = "unit_price", contactName = "contact_name"
        case adminNote = "admin_note", deviceIds = "device_ids", createdAt = "created_at"
    }
}
struct NativeOrderWrite: Encodable {
    let status: String?
    let note: String?
    let tracking: String?
    let admin_note: String?
    let device_ids: [String]?
}
struct NativeAnnouncement: Decodable, Identifiable {
    let id: Int
    let title: String
    let body: String
    let level: String
    let author: String
    let createdAt: String
    let startsAt: String
    let endsAt: String
    let audience: [String]?
    enum CodingKeys: String, CodingKey {
        case id, title, body, level, author, audience
        case createdAt = "created_at", startsAt = "starts_at", endsAt = "ends_at"
    }
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(Int.self, forKey: .id)
        title = try values.decode(String.self, forKey: .title)
        body = try values.decodeIfPresent(String.self, forKey: .body) ?? ""
        level = try values.decodeIfPresent(String.self, forKey: .level) ?? "info"
        author = try values.decodeIfPresent(String.self, forKey: .author) ?? ""
        createdAt = try values.decodeIfPresent(String.self, forKey: .createdAt) ?? ""
        startsAt = try values.decodeIfPresent(String.self, forKey: .startsAt) ?? ""
        endsAt = try values.decodeIfPresent(String.self, forKey: .endsAt) ?? ""
        audience = try values.decodeIfPresent([String].self, forKey: .audience)
    }
}
struct NativeAnnouncementWrite: Encodable {
    let title: String
    let body: String
    let level: String
    let ends_at: String?
    let push: Bool
    let user_ids: [Int]?
}

struct NativeCommerceAdminView: View {
    @Environment(AppStore.self) private var store
    @State private var tab = "products"
    @State private var products: [NativeProduct] = []
    @State private var orders: [NativeOrder] = []
    @State private var announcements: [NativeAnnouncement] = []
    @State private var editingProduct: NativeProduct?
    @State private var showProductEditor = false
    @State private var showAnnouncementEditor = false
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        VStack(spacing: 0) {
            Picker("Section", selection: $tab) {
                Text("Products").tag("products")
                Text("Orders").tag("orders")
                Text("Announcements").tag("announcements")
            }.pickerStyle(.segmented).padding()
            List {
                if let error { Text(error).foregroundStyle(.red) }
                switch tab {
                case "products":
                    ForEach(products) { product in
                        Button { editingProduct = product; showProductEditor = true } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(product.name).fontWeight(.semibold).foregroundStyle(.primary)
                                    Text(product.description ?? "No description").font(.caption).foregroundStyle(.secondary)
                                    Text(product.price, format: .currency(code: "INR")).font(.caption.weight(.semibold)).foregroundStyle(.primary)
                                }
                                Spacer()
                                Text(product.active ? "Active" : "Hidden").font(.caption).foregroundStyle(product.active ? .green : .secondary)
                            }
                        }
                    }
                case "orders":
                    ForEach(orders) { order in
                        NavigationLink {
                            NativeOrderAdminDetail(order: order) { updated in
                                if let index = orders.firstIndex(where: { $0.id == updated.id }) { orders[index] = updated }
                            }
                        } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("#\(order.id) · \(order.productName)").fontWeight(.semibold)
                                Text("\(order.contactName) · \(order.total, format: .currency(code: "INR"))").font(.caption)
                                Text("\(order.status.capitalized) · \(order.createdAt)").font(.caption2).foregroundStyle(.secondary)
                            }
                        }
                    }
                default:
                    ForEach(announcements) { notice in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(notice.title).fontWeight(.semibold)
                                Spacer()
                                Text(notice.level.uppercased()).font(.caption2).foregroundStyle(.secondary)
                            }
                            Text(notice.body).font(.subheadline).lineLimit(3)
                            Text("Ends \(notice.endsAt)").font(.caption2).foregroundStyle(.secondary)
                            Button("End announcement", role: .destructive) { Task { await end(notice) } }
                                .font(.caption)
                        }.padding(.vertical, 4)
                    }
                }
                if loading { ProgressView() }
            }
            .refreshable { await load() }
        }
        .navigationTitle("Commerce and notices")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    if tab == "products" { editingProduct = nil; showProductEditor = true }
                    else if tab == "announcements" { showAnnouncementEditor = true }
                } label: { Image(systemName: "plus") }
                .disabled(tab == "orders")
            }
        }
        .task { await load() }
        .onChange(of: tab) { _, _ in Task { await load() } }
        .sheet(isPresented: $showProductEditor) {
            NavigationStack {
                NativeProductEditor(product: editingProduct) { saved in
                    if let index = products.firstIndex(where: { $0.id == saved.id }) { products[index] = saved }
                    else { products.insert(saved, at: 0) }
                }
            }
        }
        .sheet(isPresented: $showAnnouncementEditor) {
            NavigationStack {
                NativeAnnouncementEditor { created in announcements.insert(created, at: 0) }
            }
        }
    }

    private func load() async {
        guard store.user?.isAdmin == true && !store.isViewingAs, let token = store.vault.read() else { return }
        loading = true; defer { loading = false }
        do {
            switch tab {
            case "products": products = try await store.api.request("shop/products", token: token)
            case "orders": orders = try await store.api.request("shop/orders", token: token)
            default: announcements = try await store.api.request("announcements/all", token: token)
            }
            error = nil
        } catch { self.error = error.localizedDescription }
    }
    private func end(_ notice: NativeAnnouncement) async {
        guard let token = store.vault.read() else { return }
        do {
            let _: NativeAnnouncement = try await store.api.send("announcements/\(notice.id)", method: "DELETE", token: token, body: Optional<String>.none)
            announcements.removeAll { $0.id == notice.id }
        } catch let requestError { self.error = requestError.localizedDescription }
    }
}

struct NativeProductEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let product: NativeProduct?
    let onSaved: (NativeProduct) -> Void
    @State private var name = ""
    @State private var detail = ""
    @State private var price = ""
    @State private var active = true
    @State private var error: String?
    @State private var saving = false
    var body: some View {
        Form {
            TextField("Product name", text: $name)
            TextField("Description", text: $detail, axis: .vertical).lineLimit(2...5)
            TextField("Price (INR)", text: $price).keyboardType(.decimalPad)
            Toggle("Available for sale", isOn: $active)
            if let error { Text(error).foregroundStyle(.red) }
        }
        .navigationTitle(product == nil ? "New product" : "Edit product")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) { Button("Save") { Task { await save() } }.disabled(saving || name.isEmpty || Double(price) == nil) }
        }
        .onAppear {
            guard let product else { return }
            name = product.name; detail = product.description ?? ""; price = String(product.price); active = product.active
        }
    }
    private func save() async {
        guard let token = store.vault.read(), let amount = Double(price), amount >= 0 else { return }
        saving = true; defer { saving = false }
        let body = NativeProductWrite(name: name, description: detail.isEmpty ? nil : detail, price: amount, active: active)
        do {
            let saved: NativeProduct
            if let product {
                saved = try await store.api.send("shop/products/\(product.id)", method: "PATCH", token: token, body: body)
            } else {
                saved = try await store.api.send("shop/products", method: "POST", token: token, body: body)
            }
            onSaved(saved); dismiss()
        } catch let requestError { self.error = requestError.localizedDescription }
    }
}

struct NativeOrderAdminDetail: View {
    @Environment(AppStore.self) private var store
    let order: NativeOrder
    let onSaved: (NativeOrder) -> Void
    @State private var status = ""
    @State private var tracking = ""
    @State private var note = ""
    @State private var deviceIDs = ""
    @State private var error: String?
    @State private var saving = false
    var body: some View {
        Form {
            Section("Order") {
                LabeledContent("Customer", value: order.contactName)
                LabeledContent("Phone", value: order.phone)
                LabeledContent("Product", value: order.productName)
                LabeledContent("Quantity", value: String(order.quantity))
                LabeledContent("Total", value: order.total.formatted(.currency(code: "INR")))
                LabeledContent("Address", value: "\(order.address), \(order.city), \(order.state ?? ""), \(order.pincode)")
                TextField("Assigned tracker IDs, comma separated", text: $deviceIDs, axis: .vertical)
            }
            Section("Fulfillment") {
                Picker("Status", selection: $status) {
                    ForEach(["pending", "confirmed", "processing", "shipped", "delivered", "cancelled"], id: \.self) { Text($0.capitalized).tag($0) }
                }
                TextField("Tracking reference", text: $tracking)
                TextField("Internal admin note", text: $note, axis: .vertical).lineLimit(2...5)
                Button("Save order update") { Task { await save() } }.disabled(saving)
            }
            if let error { Text(error).foregroundStyle(.red) }
        }
        .navigationTitle("Order #\(order.id)")
        .onAppear { status = order.status; tracking = order.tracking ?? ""; note = order.adminNote ?? ""; deviceIDs = order.deviceIds.joined(separator: ", ") }
    }
    private func save() async {
        guard let token = store.vault.read() else { return }
        saving = true; defer { saving = false }
        do {
            let body = NativeOrderWrite(
                status: status, note: nil, tracking: tracking.isEmpty ? nil : tracking,
                admin_note: note.isEmpty ? nil : note,
                device_ids: deviceIDs.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            )
            let saved: NativeOrder = try await store.api.send("shop/orders/\(order.id)", method: "PATCH", token: token, body: body)
            onSaved(saved)
        } catch let requestError { self.error = requestError.localizedDescription }
    }
}

struct NativeAnnouncementEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let onCreated: (NativeAnnouncement) -> Void
    @State private var title = ""
    @State private var bodyText = ""
    @State private var level = "info"
    @State private var endsAt = ""
    @State private var push = false
    @State private var targetIDs = ""
    @State private var error: String?
    @State private var saving = false
    var body: some View {
        Form {
            TextField("Title", text: $title)
            TextEditor(text: $bodyText).frame(minHeight: 130)
            Picker("Priority", selection: $level) {
                Text("Info").tag("info"); Text("Warning").tag("warning"); Text("Critical").tag("critical")
            }
            TextField("Ends at (ISO 8601, optional)", text: $endsAt)
            Toggle("Send push notification", isOn: $push)
            TextField("Target user IDs (comma separated; blank = everyone)", text: $targetIDs)
                .keyboardType(.numbersAndPunctuation)
            if let error { Text(error).foregroundStyle(.red) }
        }
        .navigationTitle("New announcement")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) { Button("Publish") { Task { await publish() } }.disabled(saving || title.isEmpty) }
        }
    }
    private func publish() async {
        guard let token = store.vault.read() else { return }
        saving = true; defer { saving = false }
        let ids = targetIDs.split(separator: ",").compactMap { Int($0.trimmingCharacters(in: .whitespaces)) }
        let body = NativeAnnouncementWrite(title: title, body: bodyText, level: level, ends_at: endsAt.isEmpty ? nil : endsAt, push: push, user_ids: ids.isEmpty ? nil : ids)
        do {
            let created: NativeAnnouncement = try await store.api.send("announcements", method: "POST", token: token, body: body)
            onCreated(created); dismiss()
        } catch let requestError { self.error = requestError.localizedDescription }
    }
}
