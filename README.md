# GPS Tracking — web dashboard

Angular dashboard for the [gps-tracking](../gps-tracking) FastAPI service. It
reads where devices are, where they have been, and whether they are still
reporting.

## Quick start

```bash
cp .env.example .env          # edit API_PROXY_TARGET if the API is elsewhere
npm install
npm start                     # http://localhost:4200
```

Accounts live in the API's database, not in this app — sign in with
whatever `BOOTSTRAP_ADMIN_USERNAME` / `BOOTSTRAP_ADMIN_PASSWORD` the API was
started with (see its README), or an account an admin created from `/users`.

The API has to be running for anything to appear. From the API repo:

```bash
BOOTSTRAP_ADMIN_USERNAME=admin BOOTSTRAP_ADMIN_PASSWORD=password \
  INGEST_API_KEY=dev-secret API_BACKEND=memory python -m api   # no database needed
```

## Demo data

```bash
npm run seed                        # 10 devices, 6 h of track each
npm run seed -- --devices 4 --hours 2 --interval 30
npm run seed -- --live 10           # keep the fleet moving, one fix / 10s
```

Positions go in through `POST /api/v1/ingest/location`. The seeder reads
`INGEST_API_KEY` straight out of `.env` itself — it is a Node CLI tool, not
part of the Angular app, so this key never reaches the browser bundle — and
it must match `INGEST_API_KEY` on the API, which returns 503 for that
endpoint until it has one.

One caveat worth knowing: the API stamps `received_at` when it accepts a row,
so a backfilled run arrives all at once. The trails, per-fix timestamps and
telemetry are real, but every device reads as **Live** and the
fixes-over-time chart shows a single bucket. `--live` is what produces a
believable ingestion history.

## Configuration

Everything lives in `.env` (see `.env.example`). `npm start` and `npm run
build` regenerate `src/environments/env.generated.ts` and `proxy.conf.json`
from it, so pointing at a different host never means editing TypeScript. Run
`npm run config` by hand after editing `.env` if a dev server is already up.

| Variable | Purpose |
| --- | --- |
| `API_BASE_URL` | Absolute API URL. Empty in dev, where the proxy handles `/api`. |
| `API_PROXY_TARGET` | Where the dev server forwards `/api`. |
| `API_BASE_URL_PROD` | Used by production builds when `API_BASE_URL` is empty. |
| `REFRESH_MS` | Poll interval. Trackers report every 10–30 s. |
| `INGEST_API_KEY` | Read by `npm run seed` only. Never enters the Angular bundle. |

`.env` holds no account credentials — nothing here is secret from a user of
the app, because there is nothing left to keep secret. Accounts live in the
API's database (see below).

## Authentication

Accounts are the **API's**, not this app's — this dashboard has no
credentials of its own anywhere. `POST /auth/login` returns a bearer token;
`AuthService` holds it and an interceptor attaches it to every call this
app's own API origin (never to a tile server or anything else fetched). The
token sits in `localStorage` as an opaque string, and a `provideAppInitializer`
call in `app.config.ts` re-checks it against `/auth/me` before the shell ever
renders, so a revoked or expired session shows the sign-in page directly
rather than a flash of the dashboard. A 401 mid-session — the account was
just deactivated, say — clears the session and bounces to `/login` from
wherever the user was, the same way.

Two roles, both created and edited from **`/users`** (admin only):

| Role | Sees |
| --- | --- |
| `admin` | the whole fleet, plus the Users admin page |
| `user` | only the devices assigned to that account |

Scoping is enforced **by the API**, not just this UI — `/devices`,
`/devices/{id}/...` and `/stats/*` all filter by the caller's assigned
devices server-side, and an unassigned device answers exactly as an unknown
one would (404, never 403), so a scoped account cannot even confirm a device
it cannot see exists. This app's own `AuthService.visible()` /
`AuthService.canSee()` are a second, client-side application of the same
rule — for rendering only, never the actual boundary.

A scoped user's dashboard tiles are the API's own numbers, unmodified — every
one of them is already computed over just that account's devices before it
leaves the server.

## Device names

Devices can be given a nickname, registration, or driver name — click the
pencil beside any device on the dashboard, the device list, the live map, the
device page, or manage the whole list at once from `/settings`. Search
matches the name as well as the IMEI, and the IMEI stays visible wherever it
matters, since that is what the API, the gateway and the hardware all use.

Names are stored **in the browser**, because the API has no field for them:
`DeviceOut` is `device_id`, `last_seen` and `fix_count`, and devices are
never registered — one appears the first time it reports. So names do not
follow a user to another machine or another browser. When the API grows a
device record, `DeviceNames` (`src/app/core/device-names.service.ts`) is the
only thing that changes; every screen already asks it for a label rather
than formatting an id itself.

## Maps

Basemaps are Esri's **Light Gray** and **Dark Gray Canvas** — muted backdrops
with roads and water held right back, so the vehicles are the loudest thing
on screen. **OpenStreetMap** (streets), **Esri World Imagery** (satellite)
and **OpenTopoMap** (terrain) are also in the layer switcher. The basemap
follows the app theme until you pick one yourself, after which it stays put.

**No API key is required.** CARTO's Positron and Dark Matter were used first
and had to be dropped: they still answer `200` without a key, but the tile
they return has *"API KEY REQUIRED"* painted across it. A status check passes
while the map reads as broken — so any basemap added here has to be looked
at, not just requested.

Esri's Canvas layers stop at zoom 16 and answer with a "Map data not yet
available" placeholder beyond it, so `maxNativeZoom` caps them there and
Leaflet upscales; zooming in goes soft rather than blank. Their place names
come as a separate transparent overlay, so each themed basemap is a base plus
its reference layer shown together.

To use a keyed provider instead, set `MAP_TILE_URL` and `MAP_TILE_KEY` in
`.env` (templates for MapTiler, Stadia and Thunderforest are in
`.env.example`); it joins the switcher and becomes the default.

## Light and dark

The button in the header cycles **light → dark → system**; system follows the
OS and keeps following it if that changes. The choice is stored per browser
and applied by a small inline script in `index.html` before Angular boots —
without that, every load flashes the wrong theme while the app starts.

Dark is not an inversion of light. Both palettes are authored, because an
inverted map UI puts the brightest thing on screen behind the data; dark mode
also damps the raster tiles so markers stay the brightest element, and light
mode leaves them alone. Every text/surface pair in both themes passes WCAG AA.

## Your own location

The **My location** button on the live map plots where the viewer is, from
the browser, with a circle showing the accuracy the browser actually claims —
a bare dot would assert a precision it has not offered, and indoors that
radius is often hundreds of metres. The panel also names the vehicle nearest
to you.

It is opt-in and off until asked. A dashboard that requests location the
moment it loads is the kind of thing people deny permanently, and none of the
map needs it. The position never reaches the API and is never stored.

## Screens

| Route | What it does |
| --- | --- |
| `/login` | Sign-in. |
| `/dashboard` | Stat tiles, fixes-over-time chart, fleet status, current-location map. |
| `/map` | Every device's latest position on one Leaflet map, with follow mode. |
| `/devices` | Searchable, sortable device list. |
| `/devices/:id` | Trail on a map, telemetry, paged history with a date-range filter, and trip replay. |
| `/users` | Admin only. Create, edit, deactivate accounts and their device access. |
| `/settings` | Push notification toggle and device nicknames for this browser. |

## Endpoints consumed

- `GET /api/v1/health` — header connectivity pill
- `GET /api/v1/stats/summary` / `/stats/fixes` — dashboard tiles and chart
- `GET /api/v1/devices` / `/devices/{id}/latest` / `/devices/{id}/locations` —
  device list, map, trail and history
- `POST /api/v1/auth/login` / `/auth/logout`, `GET /api/v1/auth/me` — sign-in
- `GET/POST /api/v1/users`, `PATCH /api/v1/users/{id}` — the Users admin page
- `GET /api/v1/push/vapid-public-key`, `POST /api/v1/push/subscribe` /
  `/unsubscribe` — the notification toggle in Settings
- `POST /api/v1/ingest/location` — `npm run seed` only

## Notifications

Settings offers a **Vehicle started / stopped** push toggle. Turning it on
registers this browser's service worker (`public/sw.js`) and sends its push
subscription to the API — from then on, a notification arrives whenever a
device this account can see crosses from `0 km/h` to moving or back, **even
with the tab closed**: that is the one thing a service worker can do that a
page's own script cannot.

Detection lives in Postgres, not in either app: a trigger on
`device_locations` (`sql/schema.sql`, the API repo) sees every insert from
both writers — the REST ingest endpoint and the TCP gateway — and fires
`pg_notify` on a genuine start/stop transition. A listener in the API process
turns that into the actual push, scoped to exactly the subscriptions that can
see that device (the same rule as everywhere else: admins see all, a scoped
account sees only its own). Web Push therefore needs a long-running API
process — it does not work in a purely serverless deployment (see the API
repo's README).

## Deploying to Cloudflare

A Worker serves the built site and forwards `/api` to the API server. Three
things describe it:

| file | what it does |
| --- | --- |
| `wrangler.toml` | assets, routing, and the compatibility date |
| `worker/index.ts` | forwards `/api/*` to the API server |
| `public/_headers` | response headers (see below) |

The browser never talks to the API directly. The site is HTTPS and the API
answers plain HTTP, so a direct call is mixed content and the browser blocks
it; going through the same origin also means the API needs no CORS
configuration and its address is not baked into the bundle. Leave
`API_BASE_URL` empty for this build, exactly as for Vercel — the app then
asks its own origin for `/api`, and the Worker does the rest.

Two things differ from the Vercel deployment, and both are Cloudflare
specifics rather than choices:

- **A rewrite is not enough.** `vercel.json` proxies `/api` with a rewrite
  rule. Cloudflare has no equivalent for an external origin, so the same job
  has to be real code — `worker/index.ts`. It also carries the live map's
  WebSocket, which is why it hands a 101 back with its socket attached
  rather than copying the response.
- **The compatibility date is load-bearing.** The API answers on port 8000,
  and Workers only honour a non-standard port in a subrequest from
  compatibility date `2024-09-02` onwards (the `allow_custom_ports` flag).
  Set it earlier and every API call quietly goes to port 80 instead, which
  looks exactly like the server being down.

Routing is entirely in `wrangler.toml`. `run_worker_first = ["/api/*"]`
means the Worker runs for the API and nothing else — every other request is
served from the uploaded assets without it. `not_found_handling =
"single-page-application"` answers a client-side route like `/devices/123`
with `index.html` instead of a 404. That pair is also what stops the SPA
fallback swallowing the API: without `run_worker_first`, `/api/v1/anything`
would match no asset and be answered with `index.html` — an HTML page where
the app expects JSON, which surfaces as a parse error rather than as a
routing mistake.

**`API_ORIGIN` must be a hostname, never an IP.** A Worker cannot fetch an
IP address: Cloudflare's edge refuses the subrequest with its own 403 and
`error code: 1003`, "Direct IP access not allowed", which reaches the
browser looking like the API rejected the call. Nothing about the response
points at DNS, so it is worth knowing before you spend an afternoon on it.
The Worker checks for this and answers with a 502 saying so, rather than
letting Cloudflare's error code speak for it.

The default therefore reaches the API as `13.205.155.148.sslip.io:8000`.
sslip.io is a public wildcard resolver that answers `<ip>.sslip.io` with
that IP and nothing else — DNS only, no traffic through it — which is the
smallest thing that satisfies the hostname requirement without owning a
domain. It is still a third party in the resolution path, and still plain
HTTP; a tunnel removes both (below).

To point the deployment elsewhere, set `API_ORIGIN` in the Worker's
environment variables (origin only: scheme, host, port).

Run it locally the way Cloudflare will:

```
npm run build
npx wrangler dev
# or against a local API:
npx wrangler dev --var API_ORIGIN:http://127.0.0.1:55920
```

### Setting up the project

In the Cloudflare dashboard, import this repository as a Worker and set:

| setting | value |
| --- | --- |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

Nothing else is required. The build needs no environment variables: `.env`
is not in the repo, and `scripts/generate-env.mjs` falls back to defaults
that are already what this deployment wants — an empty `API_BASE_URL`,
meaning the app asks its own origin for `/api` and the Worker takes it from
there. Real environment variables win over the file, so a dashboard variable
is how you set `MAP_TILE_*` or point `API_ORIGIN` elsewhere.

`.node-version` pins the toolchain, because which version a build image
defaults to is not something to find out from a failed deploy. Take the
requirement from the Angular CLI itself rather than from the framework's
published floor — the CLI wants v22.22.3 / v24.15.0 / v26.0.0 as minimums
per major line, which is well above the `^22.12.0` Angular 22 documents, and
it fails the build rather than warning. The pin is the current LTS.

One thing to watch while this lives on a branch: the Cloudflare config is
not on `main`. If the production branch is `main`, a deploy from there has
no Worker and no `/api`. Either point production at `code-cloud-flare` or
leave it until this is merged.

### Closing the last hop

The default `API_ORIGIN` reaches the API as `http://13.205.155.148:8000`.
Cloudflare serves the browser over HTTPS, so the part a user can see is
encrypted -- but that final hop from Cloudflare to the API is plain HTTP
across the public internet, and port 8000 is open to anyone who finds it.
The dashboard's own traffic includes session tokens.

A Cloudflare Tunnel closes both at once: `cloudflared` dials out from the
API box and Cloudflare routes to it, so the API needs no inbound port, no
public IP exposure and no TLS certificate of its own. On the API server:

```
curl -L https://pkg.cloudflare.com/cloudflared-linux-amd64.deb -o cloudflared.deb
sudo dpkg -i cloudflared.deb
cloudflared tunnel login
cloudflared tunnel create gps-api
```

Then `/etc/cloudflared/config.yml`:

```yaml
tunnel: <tunnel-id>
credentials-file: /root/.cloudflared/<tunnel-id>.json
ingress:
  - hostname: api.example.com
    service: http://127.0.0.1:8000
  - service: http_status:404
```

```
cloudflared tunnel route dns gps-api api.example.com
sudo cloudflared service install
```

Then set `API_ORIGIN` to `https://api.example.com` in the Worker and close
8000 in the AWS security group. That also retires the sslip.io hop and the
port-8000 compatibility-date concern in one go. Nothing in this repo changes -- that
is what `API_ORIGIN` is for. The compatibility date in `wrangler.toml`
stops being load-bearing once the API answers on 443, but leave it: it
costs nothing and the fallback origin still names port 8000.

## Notes on the code

- **Zoneless.** No zone.js; state is signals throughout.
- **A 401 signs the app out.** `api-error.interceptor.ts` clears the session
  and redirects to `/login` (with a `returnUrl`) on any 401 from this app's
  own API except sign-in itself — a revoked or expired token should never
  leave the user staring at a wall of failed requests.
- **A stale session is caught before the shell renders.** A
  `provideAppInitializer` in `app.config.ts` calls `AuthService.verify()`
  against `/auth/me` at startup, so a token restored from a previous visit is
  confirmed still valid before anything is drawn.
- **Polling pauses on a hidden tab** (`core/polling.ts`) and catches up on
  return, rather than burning requests and battery in the background.
- **One store** (`core/tracking-store.ts`) backs the three fleet screens, so
  they share one set of requests instead of three.
- **Leaflet is lazy** — it is most of the bundle and only two routes need it.
  Markers are CSS `DivIcon`s, which avoids the broken default marker images
  under asset hashing and lets a marker rotate to show heading.
- **The chart fills in empty buckets** the API omits, so an outage reads as a
  gap instead of closing up.
- **Timestamps without a zone are read as UTC**, which is what the API
  stores; reading them as local time drifts by hours.

## Tests

```bash
npm test
```

Vitest, via the Angular CLI's builder. Covers timestamp parsing, status
bucketing, track distance, bucket gap-filling, the auth gate on the shell,
sign-in/scoping/session-expiry in `AuthService`, the push-notification
subscribe/unsubscribe flow, and the 401-redirect interceptor.
