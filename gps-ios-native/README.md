# GPS Tracking — Native iOS

A native SwiftUI application for the GPS Tracking API. This directory is independent of the Angular/Capacitor client and Android wrapper.

## Architecture
- SwiftUI navigation and observable application state (iOS 17+)
- MapKit for native fleet mapping
- URLSession async/await for REST and URLSessionWebSocketTask for live fixes
- Keychain for bearer-token storage
- Codable API models and role/feature checks; backend authorization remains authoritative
- Reuses the existing FastAPI `/api/v1` contract

## Open in Xcode
```sh
brew install xcodegen
cd gps-ios-native
xcodegen generate
open GPSTracking.xcodeproj
```

Set `API_BASE_URL` to the deployed dashboard/Worker origin in the Xcode scheme or generated Info.plist. It must be the origin only (no `/api/v1` suffix); the app appends `/api/v1`.

## Implemented native workflows
- Sign-in, Keychain session restore, sign-out and profile editing
- Fleet dashboard, vehicle list/detail and native MapKit live map
- Authenticated live WebSocket stream with exponential reconnect
- Vehicle history with selectable vehicle and date/time window
- Trip, driving, engine-hours, trend and geofence report requests
- Alert history, geofence listing and map-provider administration settings
- Support ticket creation, conversation replies and open/close status
- Customer services directory, saved places, tracker shop/orders and anti-theft data
- Admin directory for tracker allowlist/attempts/attention/intervals, system health/usage/latency, audit, crashes, logs, products, orders and announcements
- Admin user listing

## Remaining parity work
This is a substantial native feature port, but it is **not yet full Android/Angular parity**. The following still need complete native CRUD and end-to-end verification: geofence drawing/edit/delete, user create/edit/permissions/device assignment, device profile/subscription/claim/archive/relay/tracker commands, tracker packet capture, product and order administration, announcement creation/targeting, complete server log filtering/paging, saved-place editing/deletion, push registration and notification delivery, background refresh, localization, accessibility review, widget/live activity support, and automated API/UI tests.

The API base URL and live WebSocket route must be verified against the production Worker origin. Server-side permission checks remain required for every write. Do not treat a visible admin link as permission to perform an operation.

## Build and verification
Requires Xcode 16+ and an Apple SDK. The GitHub Actions workflow generates the Xcode project with XcodeGen and builds an iOS Simulator target on macOS. A successful simulator build is necessary but does not replace API integration tests on a configured environment.
