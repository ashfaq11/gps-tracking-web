import SwiftUI

struct NativeOnboardingView: View {
    @AppStorage("gps.ios.onboardingCompleted") private var completed = false
    @State private var page = 0
    private let slides: [(String, String, String)] = [
        ("location.fill", "Your fleet at a glance", "See vehicle status, latest positions, ignition, signal and battery details in one native dashboard."),
        ("map.fill", "Track vehicles live", "Use Apple Maps, live updates, vehicle history, trip reports and geofence activity."),
        ("bell.badge.fill", "Stay informed", "Review alerts, configure notification permission and use background refresh where iOS allows it.")
    ]
    var body: some View {
        VStack(spacing: 24) {
            TabView(selection: $page) {
                ForEach(Array(slides.enumerated()), id: \.offset) { index, slide in
                    VStack(spacing: 20) {
                        Image(systemName: slide.0).font(.system(size: 54)).foregroundStyle(.tint)
                        Text(slide.1).font(.title.bold()).multilineTextAlignment(.center)
                        Text(slide.2).font(.body).foregroundStyle(.secondary).multilineTextAlignment(.center).padding(.horizontal, 24)
                    }.tag(index)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .always))
            Button(page == slides.count - 1 ? "Get started" : "Continue") {
                if page == slides.count - 1 { completed = true } else { page += 1 }
            }
            .buttonStyle(.borderedProminent)
            .frame(maxWidth: .infinity)
            Button("Skip tour") { completed = true }.font(.footnote).foregroundStyle(.secondary)
        }
        .padding()
    }
}
