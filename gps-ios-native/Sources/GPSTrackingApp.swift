import SwiftUI

@main
struct GPSTrackingApp: App {
    @State private var store = AppStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .tint(Color.accentColor)
        }
    }
}

struct RootView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        Group {
            if store.isAuthenticated {
                VStack(spacing: 0) {
                    if store.isViewingAs {
                        HStack {
                            Text("Viewing as \\(store.user?.displayName ?? "account") · Read only")
                                .font(.subheadline.weight(.semibold))
                            Spacer()
                            Button("Exit") { Task { await store.exitViewAs() } }
                                .font(.subheadline.weight(.bold))
                        }
                        .padding(.horizontal, 16).padding(.vertical, 9)
                        .background(Color.orange.opacity(0.18))
                    }
                    MainTabView()
                }
            } else {
                LoginView()
            }
        }
        .task { await store.restoreSession() }
    }
}
