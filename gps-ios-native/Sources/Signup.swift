import SwiftUI

struct NativeSignupView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var username = ""
    @State private var password = ""
    @State private var fullName = ""
    @State private var email = ""
    @State private var mobile = ""
    @State private var deviceID = ""
    @State private var acceptedTerms = false
    @State private var creating = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("Account") {
                    TextField("Username", text: $username).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Password", text: $password)
                    TextField("Full name", text: $fullName)
                    TextField("Email", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                    TextField("Mobile", text: $mobile).keyboardType(.phonePad)
                }
                Section("Optional tracker") {
                    TextField("Tracker IMEI", text: $deviceID).keyboardType(.numberPad)
                    Text("You can also claim a tracker after signing in.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section {
                    Toggle("I accept the Terms and Privacy Policy", isOn: $acceptedTerms)
                    Text("You must accept the service terms to create an account.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if let error { Section { Text(error).foregroundStyle(.red) } }
                Section {
                    Button {
                        Task { await signup() }
                    } label: {
                        HStack { Spacer(); if creating { ProgressView() }; Text("Create account"); Spacer() }
                    }.disabled(creating || username.trimmingCharacters(in: .whitespaces).isEmpty || password.count < 8 || !acceptedTerms)
                }
            }
            .navigationTitle("Create account")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }

    private func signup() async {
        creating = true; error = nil; defer { creating = false }
        let body = NativeSignupBody(
            username: username.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password,
            full_name: fullName.isEmpty ? nil : fullName,
            email: email.isEmpty ? nil : email,
            mobile: mobile.isEmpty ? nil : mobile,
            device_id: deviceID.isEmpty ? nil : deviceID,
            accepted_terms: acceptedTerms
        )
        do {
            let result: LoginResponse = try await store.api.send("auth/signup", method: "POST", body: body)
            store.acceptSession(result)
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}
