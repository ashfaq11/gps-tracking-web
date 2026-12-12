# GPS Tracking — Native iOS

A native SwiftUI application in its own directory. The parity baseline is `android-native/` (the Kotlin/Jetpack Compose app), with the Angular client and FastAPI `/api/v1` contract as supporting references.

## Architecture
- SwiftUI and observable state, iOS 17+
- MapKit for native iOS maps (not a WebView or embedded Android map provider)
- URLSession async/await for REST and URLSessionWebSocketTask for live fixes
- Keychain bearer-token storage
- Codable API models, role/feature gates and server-authoritative authorization
- Same backend and account/device scope as Android

## Generate and open
```sh
brew install xcodegen
cd gps-ios-native
xcodegen generate
open GPSTracking.xcodeproj
```

Set `API_BASE_URL` to the deployed dashboard/Cloudflare Worker origin in the Xcode scheme or generated Info.plist. Use the origin only, without `/api/v1`; the client appends that path.

## Implemented native workflows
- Sign-in, Keychain session restore, sign-out, profile/password editing
- Fleet dashboard/list, MapKit map, WebSocket live fixes, reconnect and expired-session handling
- Latest-position snapshot refresh and paged history
- Trip, driving, engine-hours, trend and geofence report requests; trip/driving/engine-hours CSV export through the share sheet
- Alerts and geofence listing; circle/polygon coordinate-based geofence create/edit/delete
- GPS AI chat when enabled by the server
- Support ticket create/reply/open-close
- Saved-place create/edit/share/delete
- Vehicle profile/icon, subscription dates, anti-theft, share code, relay, tracker interval, packet capture and archive controls
- Admin user create/edit, roles, active state, vehicle assignment and feature permissions
- Tracker allowlist approval/removal, attempt dismissal, auto-approve policy, bulk report-rate changes and renewals view
- Tracker SMS-center commands, top-place and ignition diagnostics
- Admin data views for system health/usage/latency, audit, engine audit, crashes, logs, products, orders and announcements
- Web map-provider availability controls; iOS maps use Apple MapKit

- History keeps each loaded period on the phone for 7 days (per account, cleared on sign-out) and shows it when the server can't be reached
- Android-style navigation: Home / Vehicles / Live / History / More tabs; Home status tiles (Online, Recently seen, Not updating, Offline) that open a filtered Vehicles list, today's distance and halts, recently seen; Vehicles search, status filter and pinning; More menu grouped as on Android

## Remaining parity work
Already native: alert filters/paging/mark-seen/preferences, map-tap geofence editor, shop checkout and order management, product and announcement authoring, signup, claim-device, view-as, account deletion, first-run tour, biometric lock, theme/battery preferences, widget and Live Activity.

Still open versus Android:
- Dedicated admin screens for position storage and engine log (renewals, archive, attention, crashes, system health, trackers and report rate are now native and linked from More)
- Server-log and audit filtering/drill-down; PDF export
- Localization/RTL (Android reads the exported web `assets/i18n/*.json`)
- Real push delivery: needs APNs credentials and a server sender, which this repo does not have
- Marker clustering, in-app update prompt, automated API/UI tests

The GitHub Actions workflow generates the Xcode project and builds an iOS Simulator target on macOS. A green simulator build does not establish production API integration, background delivery, or full parity.
