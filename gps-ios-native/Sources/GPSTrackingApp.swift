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
                MainTabView()
            } else {
                LoginView()
            }
        }
        .task { await store.restoreSession() }
    }
}
