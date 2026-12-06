# GPS Tracking — Native iOS

A native SwiftUI application in its own directory. The parity baseline is `android-native/` (the Kotlin/Jetpack Compose app), with the Angular client and FastAPI `/api/v1` contract used as supporting references.

## Architecture
- SwiftUI and observable state, iOS 17+
- MapKit for native iOS maps (not a WebView or embedded Android map provider)
- URLSession async/await for REST and URLSessionWebSocketTask for live fixes
- Keychain for bearer-token storage
- Codable API models, role/feature gates and server-authoritative authorization
- Same authenticated backend and account/device scope as Android

## Generate and open
```sh
brew install xcodegen
cd gps-ios-native
xcodegen generate
open GPSTracking.xcodeproj
```

Set `API_BASE_URL` to the deployed dashboard/Cloudflare Worker origin in the Xcode scheme or generated Info.plist. Use the origin only, without `/api/v1`; the client appends that path.

## Implemented in this port
- Sign-in, Keychain session restore, sign-out, profile editing and password change
- Fleet dashboard, vehicle list/detail and MapKit map with WebSocket updates
- Reconnecting live socket, latest-fleet snapshot refresh, session-expiry handling and paged vehicle history
- Date-range requests for trip, driving, engine-hours, trend and geofence reports
- Alerts and geofence listings
- Native GPS AI chat when the server feature is configured
- Support ticket creation, conversation replies and open/close
- Customer service directory, tracker shop/order data and anti-theft data
- Saved places listing
- Admin user creation/editing, roles, active state, vehicle assignment and feature permissions
- Admin data views for tracker allowlist/attempts/attention/intervals, system health/usage/latency, audit, engine audit, crashes, logs, products, orders and announcements
- Server map-provider controls for web map availability; iOS itself uses MapKit

## Android parity still outstanding
This is **not yet complete Android feature parity**. The native Android reference has additional working flows that still need native iOS equivalents and end-to-end tests:
- Vehicle profile/icon editing, archive/restore, subscriptions and renewal dates, share-code management, anti-theft controls per vehicle, relay/engine cut-off, tracker interval/center commands, packet log/capture, top places and ignition diagnostics
- Full geofence drawing/edit/delete and geofence event/report drill-down
- Full alert filtering, paging, mark-seen synchronization, notification preferences and reliable background notification delivery
- Saved-place create/edit/delete and map labels
- Full tracker allowlist approval/removal/auto-approve controls and bulk report-rate changes
- Complete shop product CRUD, customer checkout, order status/shipping/tracker assignment
- Announcement creation, targeting and expiry
- Complete server-log filtering/paging and failed-login audit drill-down
- CSV/PDF report export and native share sheets
- Signup/claim-device flows, view-as support, account deletion, first-run tour, biometric app lock, localization/RTL, theme/battery preferences and app-update flow
- iOS push notification registration/delivery, background processing, widgets/Live Activities, accessibility review and automated API/UI tests

The GitHub Actions workflow builds the iOS Simulator target on macOS. A green simulator build does not establish API integration, production-host configuration, background delivery, or full parity.
