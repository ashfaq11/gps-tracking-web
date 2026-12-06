# iOS implementation rules

- Use the SwiftUI, Swift concurrency, URLSession, MapKit, and Keychain patterns from https://github.com/dpearson2699/swift-ios-skills.
- Keep this native app isolated in `gps-ios-native/`; do not change Android or web behavior to make iOS work.
- Use the existing FastAPI `/api/v1` contract; preserve server-side authorization and feature gates.
- Never duplicate business rules in the client when the API already enforces them.
- Keep bearer tokens in Keychain, never UserDefaults or source control.
- Use structured concurrency; cancel polling and socket tasks when scenes/background state changes.
- Add tests for API decoding, role/feature gates, and user-visible flows.
- Feature parity means actual working screens and API actions, not placeholder links. Track incomplete ports explicitly.
