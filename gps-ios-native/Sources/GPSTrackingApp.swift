import SwiftUI
import LocalAuthentication

@main
struct GPSTrackingApp: App {
    @UIApplicationDelegateAdaptor(NativeAppDelegate.self) private var appDelegate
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
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("gps.ios.biometricLock") private var lockEnabled = false
    @AppStorage("gps.ios.appearance") private var appearance = "system"
    @AppStorage("gps.ios.onboardingCompleted") private var onboardingCompleted = false
    @State private var locked = false
    @State private var backgroundedAt: Date?

    var body: some View {
        Group {
            if store.isAuthenticated {
                if onboardingCompleted {
                    VStack(spacing: 0) {
                        if store.isViewingAs {
                            HStack {
                                Text("Viewing as \(store.user?.displayName ?? "account") · Read only")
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
                    NativeOnboardingView()
                }
            } else {
                LoginView()
            }
        }
        .preferredColorScheme(appearance == "dark" ? .dark : appearance == "light" ? .light : nil)
        .overlay {
            if locked && store.isAuthenticated {
                VStack(spacing: 18) {
                    Image(systemName: "lock.fill").font(.system(size: 42)).foregroundStyle(.tint)
                    Text("GPS Tracking is locked").font(.title2.bold())
                    Text("Authenticate to continue").foregroundStyle(.secondary)
                    Button("Unlock") { Task { await authenticate() } }.buttonStyle(.borderedProminent)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.background)
            }
        }
        .task {
            await store.restoreSession()
            if lockEnabled && store.isAuthenticated { locked = true; await authenticate() }
        }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .background, .inactive:
                if lockEnabled { backgroundedAt = .now }
            case .active:
                if lockEnabled, let backgroundedAt, Date.now.timeIntervalSince(backgroundedAt) >= 30, store.isAuthenticated {
                    locked = true
                    Task { await authenticate() }
                }
                self.backgroundedAt = nil
            @unknown default: break
            }
        }
    }

    @MainActor private func authenticate() async {
        let context = LAContext()
        context.localizedCancelTitle = "Cancel"
        do {
            let success = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock GPS Tracking")
            locked = !success
        } catch {
            locked = true
        }
    }
}
