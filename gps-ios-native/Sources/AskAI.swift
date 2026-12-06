import SwiftUI

struct NativeAskTurn: Encodable {
    let role: String
    let text: String
}
struct NativeAskBody: Encodable {
    let question: String
    let history: [NativeAskTurn]
}
struct NativeAIStatus: Decodable { let enabled: Bool }
struct NativeAIAnswer: Decodable { let answer: String }

struct NativeChatMessage: Identifiable {
    let id = UUID()
    let role: String
    let text: String
}

struct NativeAskAIView: View {
    @Environment(AppStore.self) private var store
    @State private var messages: [NativeChatMessage] = []
    @State private var question = ""
    @State private var enabled = false
    @State private var sending = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 0) {
            if !enabled {
                ContentUnavailableView("GPS AI is not configured", systemImage: "sparkles", description: Text("An administrator must enable Ask AI in the server settings."))
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 12) {
                        ForEach(messages) { message in
                            HStack {
                                if message.role == "model" { bubble(message.text, isUser: false); Spacer(minLength: 36) }
                                else { Spacer(minLength: 36); bubble(message.text, isUser: true) }
                            }
                        }
                        if sending { HStack { ProgressView(); Text("Thinking…").foregroundStyle(.secondary); Spacer() } }
                    }.padding()
                }
                if let error { Text(error).font(.caption).foregroundStyle(.red).padding(.horizontal) }
                HStack(alignment: .bottom, spacing: 8) {
                    TextField("Ask about your fleet…", text: $question, axis: .vertical)
                        .lineLimit(1...5).textFieldStyle(.roundedBorder)
                    Button { Task { await send() } } label: { Image(systemName: "arrow.up.circle.fill").font(.title) }
                        .disabled(question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || sending)
                }.padding()
            }
        }
        .navigationTitle("GPS AI")
        .task { await loadStatus() }
    }

    private func bubble(_ text: String, isUser: Bool) -> some View {
        Text(text)
            .padding(12)
            .foregroundStyle(isUser ? Color.white : Color.primary)
            .background(isUser ? Color.accentColor : Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 16))
            .frame(maxWidth: 300, alignment: isUser ? .trailing : .leading)
    }

    private func loadStatus() async {
        guard let token = store.vault.read() else { return }
        do { let status: NativeAIStatus = try await store.api.request("ai/status", token: token); enabled = status.enabled }
        catch { self.error = error.localizedDescription }
    }

    private func send() async {
        guard let token = store.vault.read() else { return }
        let prompt = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { return }
        question = ""; error = nil
        let previous = messages.map { NativeAskTurn(role: $0.role == "model" ? "model" : "user", text: $0.text) }
        messages.append(NativeChatMessage(role: "user", text: prompt))
        sending = true; defer { sending = false }
        do {
            let response: NativeAIAnswer = try await store.api.send(
                "ai/ask", method: "POST", token: token,
                body: NativeAskBody(question: prompt, history: previous)
            )
            messages.append(NativeChatMessage(role: "model", text: response.answer))
        } catch { self.error = error.localizedDescription }
    }
}
