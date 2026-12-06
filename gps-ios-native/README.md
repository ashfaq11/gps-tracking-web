# GPS Tracking — Native iOS

A native SwiftUI application for the GPS Tracking API. This directory is independent of the web/Capacitor client and Android Kotlin app.

## Architecture
- SwiftUI + NavigationStack, iOS 17+
- MapKit and CoreLocation for native maps/location
- URLSession async/await for REST and URLSessionWebSocketTask for live updates
- Keychain for bearer-token storage
- Codable API models, observable session/store, role and feature gates
- Same `/api/v1` backend and server-side authorization as Android

## Open in Xcode
Generate the Xcode project with XcodeGen:
```sh
brew install xcodegen
cd gps-ios-native
xcodegen generate
open GPSTracking.xcodeproj
```

Set `API_BASE_URL` in the Xcode scheme build settings or Info.plist to the API origin (the client appends `/api/v1`). The default is the production GPS dashboard origin.

## Feature parity checklist
The native shell, secure authentication, fleet list, dashboard, MapKit live-map foundation, vehicle history, trip reports, alerts, geofences, account and settings are implemented as the first vertical slice. Remaining Android-specific administrative workflows and advanced reports must be ported endpoint-by-endpoint before calling the iOS app feature-complete. All writes continue to be authorized by the API; viewer mode is read-only.

## Build
Requires Xcode 16+ and an Apple platform SDK. CI should build this target on macOS; Linux cannot compile or run SwiftUI/MapKit.
