import SwiftUI

struct NativeShopOrderBody: Encodable {
    let product_id: Int
    let quantity: Int
    let contact_name: String
    let phone: String
    let address: String
    let city: String
    let state: String?
    let pincode: String
    let notes: String?
}

struct NativeShopView: View {
    @Environment(AppStore.self) private var store
    @State private var products: [NativeProduct] = []
    @State private var selected: NativeProduct?
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(.red) }
            ForEach(products.filter(\.active)) { product in
                if store.canMutate {
                    Button { selected = product } label: {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(product.name).fontWeight(.semibold).foregroundStyle(.primary)
                        if let detail = product.description { Text(detail).font(.subheadline).foregroundStyle(.secondary) }
                        Text(product.price, format: .currency(code: "INR")).font(.headline).foregroundStyle(.primary)
                    }.padding(.vertical, 5)
                    }
                } else {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(product.name).fontWeight(.semibold)
                        Text(product.price, format: .currency(code: "INR")).font(.headline)
                    }.padding(.vertical, 5)
                }
            }
            if products.isEmpty && !loading { ContentUnavailableView("No products available", systemImage: "shippingbox") }
        }
        .navigationTitle("Tracker shop")
        .task { await load() }
        .refreshable { await load() }
        .sheet(item: $selected) { product in
            NavigationStack { NativeCheckoutView(product: product) }
        }
    }

    private func load() async {
        guard let token = store.vault.read() else { return }
        loading = true; defer { loading = false }
        do { products = try await store.api.request("shop/products", token: token) }
        catch { self.error = error.localizedDescription }
    }
}

struct NativeCheckoutView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let product: NativeProduct
    @State private var quantity = 1
    @State private var contactName = ""
    @State private var phone = ""
    @State private var address = ""
    @State private var city = ""
    @State private var state = ""
    @State private var pincode = ""
    @State private var notes = ""
    @State private var error: String?
    @State private var submitting = false
    @State private var placed = false

    var body: some View {
        Form {
            Section("Order") {
                LabeledContent("Product", value: product.name)
                LabeledContent("Unit price", value: product.price.formatted(.currency(code: "INR")))
                Stepper("Quantity · \(quantity)", value: $quantity, in: 1...20)
                LabeledContent("Total", value: (product.price * Double(quantity)).formatted(.currency(code: "INR")))
            }
            Section("Delivery details") {
                TextField("Contact name", text: $contactName)
                TextField("Phone", text: $phone).keyboardType(.phonePad)
                TextField("Address", text: $address, axis: .vertical).lineLimit(2...4)
                TextField("City", text: $city)
                TextField("State", text: $state)
                TextField("PIN code", text: $pincode).keyboardType(.numberPad)
                TextField("Notes (optional)", text: $notes, axis: .vertical).lineLimit(2...4)
            }
            if let error { Text(error).foregroundStyle(.red) }
            if placed { Label("Order placed", systemImage: "checkmark.circle.fill").foregroundStyle(.green) }
        }
        .navigationTitle("Checkout")
        .disabled(!store.canMutate)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                if store.canMutate {
                    Button("Place order") { Task { await place() } }
                        .disabled(submitting || contactName.isEmpty || phone.isEmpty || address.isEmpty || city.isEmpty || pincode.isEmpty)
                }
            }
        }
    }

    private func place() async {
        guard let token = store.vault.read() else { return }
        submitting = true; error = nil; defer { submitting = false }
        let body = NativeShopOrderBody(
            product_id: product.id, quantity: quantity,
            contact_name: contactName, phone: phone, address: address,
            city: city, state: state.isEmpty ? nil : state,
            pincode: pincode, notes: notes.isEmpty ? nil : notes
        )
        do {
            let _: NativeOrder = try await store.api.send("shop/orders", method: "POST", token: token, body: body)
            placed = true
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

struct NativeMyOrdersView: View {
    @Environment(AppStore.self) private var store
    @State private var orders: [NativeOrder] = []
    @State private var errorMessage: String?
    @State private var loading = false
    @State private var cancelTarget: NativeOrder?
    var body: some View {
        List {
            if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
            ForEach(orders) { order in
                VStack(alignment: .leading, spacing: 4) {
                    HStack { Text("#\(order.id) · \(order.productName)").fontWeight(.semibold); Spacer(); Text(order.status.capitalized).font(.caption).foregroundStyle(.secondary) }
                    Text("\(order.quantity) × \(order.unitPrice.formatted(.currency(code: "INR"))) · Total \(order.total.formatted(.currency(code: "INR")))")
                        .font(.caption)
                    Text("\(order.contactName) · \(order.phone)").font(.caption).foregroundStyle(.secondary)
                    if let tracking = order.tracking { Text("Tracking: \(tracking)").font(.caption).foregroundStyle(.tint) }
                    Text(order.createdAt).font(.caption2).foregroundStyle(.tertiary)
                    if store.canMutate && ["pending", "confirmed"].contains(order.status.lowercased()) {
                        Button("Cancel order", role: .destructive) { cancelTarget = order }
                            .font(.caption)
                    }
                }.padding(.vertical, 4)
            }
            if orders.isEmpty && !loading { ContentUnavailableView("No orders yet", systemImage: "shippingbox") }
        }
        .navigationTitle("My orders")
        .confirmationDialog("Cancel this order?", isPresented: Binding(
            get: { cancelTarget != nil },
            set: { if !$0 { cancelTarget = nil } }
        ), titleVisibility: .visible) {
            Button("Cancel order", role: .destructive) { if let order = cancelTarget { Task { await cancel(order) } } }
            Button("Keep order", role: .cancel) { cancelTarget = nil }
        } message: {
            Text("The order will be cancelled if it has not entered fulfillment.")
        }
        .task { await load() }
        .refreshable { await load() }
    }
    private func cancel(_ order: NativeOrder) async {
        guard let token = store.vault.read() else { return }
        do {
            let updated: NativeOrder = try await store.api.send("shop/orders/\(order.id)/cancel", method: "POST", token: token, body: NativeAdminEmptyBody())
            if let index = orders.firstIndex(where: { $0.id == updated.id }) { orders[index] = updated }
            cancelTarget = nil
        } catch { self.errorMessage = error.localizedDescription }
    }
    private func load() async {
        guard let token = store.vault.read() else { return }
        loading = true; defer { loading = false }
        do { orders = try await store.api.request("shop/orders", token: token) }
        catch { self.errorMessage = error.localizedDescription }
    }
}
