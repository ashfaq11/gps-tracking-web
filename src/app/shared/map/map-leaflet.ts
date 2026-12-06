import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { CircleMarker, Layer, LayerGroup, Map as LeafletMap, Marker, Polyline } from 'leaflet';

import { environment } from '../../../environments/environment';
import { formatDurationMin } from '../../core/format';
import { Language } from '../../core/language.service';
import { MapFallback } from '../../core/map-fallback.service';
import { Theme } from '../../core/theme.service';
import { haltLabelFontSize } from './halt-label-size';
import { cachedTileLayer } from './cached-tile-layer';
import { COMPACT_SCALE, effectiveMarkerScale } from './marker-zoom-scale';
import { Geofence } from '../../core/models';
import { markerCaption } from './marker-caption';
import { GlidePlanner, metresBetween } from './marker-glide';
import { MapMarker, MapPin, MapPoint, MapTrack, MapTrail } from './map.types';
import { TileEvent, TileFallback, leafletChain, rememberSource, rememberedSource } from './tile-fallback';
import {
  ARROW_MIN_ZOOM,
  ARROW_SPACING_PX,
  GAP_COLOR,
  GAP_WIDTH,
  ROUTE_CASING_COLOR,
  ROUTE_CASING_WIDTH,
  ROUTE_WIDTH,
  haltMarkElement,
  historyMarkUrl,
  parkPinScale,
} from './history-marks';
import { DEFAULT_VEHICLE_ICON, vehicleSvg } from './vehicle-icons';
import { Loading } from '../ui/loading';

/**
 * Traffic-light-style status colours, one shade more saturated than the
 * previous set so the disc reads clearly at 24px against either basemap.
 * Offline is lightened rather than darkened -- a dark grey on the Dark
 * basemap nearly disappeared.
 */
const STATUS_COLORS: Record<string, string> = {
  live: '#22c55e',
  idle: '#f59e0b',
  stale: '#f97316',
  offline: '#94a3b8',
};

/**
 * The two conventional map colours, kept as they are recognised elsewhere:
 * blue for "you are here", red for a dropped pin. Using anything else here
 * costs the reader the one thing they already know how to read on a map.
 */
const CURRENT_BLUE = '#4285f4';

/** The red the geofence editor draws with, so a fence reads the same on
 * the live map as where it was drawn. */
const GEOFENCE_COLOR = '#dc2626';
const GEOFENCE_PANE = 'geofences';
const GEOFENCE_STYLE = {
  color: GEOFENCE_COLOR,
  weight: 2,
  fillColor: GEOFENCE_COLOR,
  fillOpacity: 0.08,
};
const PIN_RED = '#ea4335';

/**
 * The selected vehicle follows the user's active accent preference.
 * Status colors remain semantic; the selected row and marker are updated
 * together so the focused vehicle remains easy to identify.
 */
const SELECTED_ACCENT_FALLBACK = '#0f766e';

function selectedAccentColor(): string {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return SELECTED_ACCENT_FALLBACK;
  }
  return (
    getComputedStyle(document.documentElement).getPropertyValue('--selection').trim() ||
    SELECTED_ACCENT_FALLBACK
  );
}

/**
 * A halted vehicle's disc colour -- same amber as the corner pause-badge
 * (see .halted-badge below), so the two read as one fact instead of two.
 * Below selection in priority (a selected device still shows the accent, its
 * own more deliberate, temporary signal) but above ordinary status: the
 * whole point is that "parked" should be visible without having to spot a
 * small badge first.
 */
const HALTED_AMBER = '#f59e0b';

/**
 * Trail colours per theme. A pale cyan that glows on Dark Matter is washed
 * out on Positron's near-white, so the light theme takes a darker, denser
 * blue and outlines marks in white instead of near-black.
 */
const TRAIL = {
  dark: { line: '#38bdf8', dot: '#7dd3fc', arrow: '#7dd3fc', outline: '#0b1017' },
  light: { line: '#0369a1', dot: '#0284c7', arrow: '#0369a1', outline: '#ffffff' },
} as const;

/**
 * Basemaps, all genuinely key-less.
 *
 * Esri's Light Gray and Dark Gray Canvas are the muted pair a tracking map
 * wants: roads and water held right back so the vehicles are the loudest
 * thing on screen. They are served from ArcGIS Online without an account.
 *
 * CARTO's Positron and Dark Matter were here first and had to go. They still
 * answer 200 without a key -- but the tile they return has "API KEY
 * REQUIRED" painted across it, so a status check passes while the map reads
 * as broken. Anything added here must be looked at, not just requested.
 *
 * Esri's Canvas layers carry no place names; the labels are a separate
 * transparent overlay, so each themed basemap is a base plus its reference
 * layer shown together.
 */
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const ESRI_ATTRIBUTION = 'Tiles &copy; Esri';

/** The basemap every map opens on, light theme or dark. */
const DEFAULT_BASEMAP = 'Streets';

const BASEMAPS = [
  {
    name: 'Light',
    url: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
    labels: `${ESRI}/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`,
    attribution: `${ESRI_ATTRIBUTION}, HERE, Garmin, &copy; OpenStreetMap contributors`,
    maxZoom: 19,
    /**
     * Canvas has no tiles past 16 -- it answers 200 with a "Map data not yet
     * available" placeholder. Capping the native zoom makes Leaflet upscale
     * level 16 instead, so zooming in goes soft rather than blank.
     */
    maxNativeZoom: 16,
    // Not the light-theme default -- Streets (below) is, by request; this
    // stays selectable for the plainer, data-overlay look.
    theme: null,
  },
  {
    name: 'Dark',
    url: `${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
    labels: `${ESRI}/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`,
    attribution: `${ESRI_ATTRIBUTION}, HERE, Garmin, &copy; OpenStreetMap contributors`,
    maxZoom: 19,
    maxNativeZoom: 16,
    // Kept as the dark-theme default: raw OSM tiles are drawn for a light
    // background, and a bright white basemap under a dark app chrome is
    // exactly the mismatch this theme-following exists to avoid. There is
    // no ready dark-styled equivalent of Streets without an API key.
    theme: 'dark' as const,
  },
  {
    name: 'Streets',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    labels: null,
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
    maxNativeZoom: 19,
    // The light-theme default -- real place/road labels, reads like Google
    // Maps. Raw tile.openstreetmap.org: OSM's usage policy disallows
    // production/heavy use and it actively blocks traffic it flags (hit
    // "Access denied" from it directly while testing a deployment of this
    // app) -- worth a paid provider (MapTiler etc., see .env's
    // MAP_TILE_* vars) if this app gets real production traffic.
    theme: 'light' as const,
  },
  {
    name: 'Satellite',
    url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
    labels: null,
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
    maxZoom: 19,
    /**
     * Past the imagery an area has, Esri answers 200 with a "Map data not
     * yet available" placeholder -- around many Indian towns that starts
     * at 18. Level 17 is there almost everywhere; closer in, Leaflet
     * enlarges it, softer but never a placeholder.
     */
    maxNativeZoom: 17,
    theme: null,
  },
  {
    name: 'Terrain',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    labels: null,
    attribution: '&copy; OpenStreetMap contributors, SRTM &copy; OpenTopoMap',
    maxZoom: 19,
    maxNativeZoom: 17,
    theme: null,
  },
] as const;

/**
 * The basemaps actually offered: the built-ins, plus a configured provider
 * from .env if there is one. A configured basemap goes first and becomes the
 * default, because someone who supplied a key wants to see those tiles.
 */
const AVAILABLE_BASEMAPS: {
  name: string;
  url: string;
  labels: string | null;
  attribution: string;
  maxZoom: number;
  maxNativeZoom: number;
  theme: 'light' | 'dark' | null;
}[] = [
  ...(environment.mapTile.url
    ? [
        {
          name: environment.mapTile.name || 'Custom',
          url: environment.mapTile.url,
          labels: null,
          attribution: environment.mapTile.attribution,
          maxZoom: 20,
          maxNativeZoom: 20,
          theme: null,
        },
      ]
    : []),
  ...BASEMAPS.map((basemap) => ({ ...basemap })),
];

/**
 * Leaflet wrapped as a component.
 *
 * Leaflet is imperative and Angular is not, so the bridge is deliberately
 * narrow: inputs describe what should be on the map, effects diff that
 * against what is on it, and nothing outside this file touches a Leaflet
 * object. Markers are DivIcons built from CSS rather than Leaflet's default
 * PNG pins -- those resolve their images relative to the stylesheet, which
 * breaks under the CLI's asset hashing, and a CSS marker can also be rotated
 * to show heading.
 *
 * Leaflet itself is imported dynamically. It is ~150 kB and only two screens
 * need it, so it is fetched when a map is first rendered rather than bundled
 * into every route.
 */
/** How close the focus button brings the camera to a single vehicle --
 * street level, where the road it is on is readable. (Leaflet raster
 * scale; MapLibre uses one less for the same view.) */
const FOCUS_ZOOM = 16;

@Component({
  selector: 'app-map-leaflet',
  imports: [Loading],
  template: `
    <div class="canvas" #canvas></div>
    @if (!ready()) {
      <div class="loading muted"><app-loading>Loading map…</app-loading></div>
    }
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      height: 100%;
      min-height: 240px;
      background: var(--map-surface);
    }

    .canvas {
      position: absolute;
      inset: 0;
    }

    :host ::ng-deep .fullscreen-control a {
      font-size: 15px;
      line-height: 26px;
      text-align: center;
    }

    .loading {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      pointer-events: none;
    }

    /* Marker styles are global-ish by necessity: Leaflet appends icon
       elements outside this component's DOM, so emulated encapsulation
       attributes never reach them. */
    /* The vehicle marker: the bare vehicle glyph itself and a heading arrow
       outside it -- no ring, disc or wash framing the icon in its resting
       state; the vehicle's own shape is the marker. */
    :host ::ng-deep .device-pin {
      display: grid;
      place-items: center;
      width: calc(65px * var(--marker-scale, 1));
      height: calc(65px * var(--marker-scale, 1));
      position: relative;
    }

    /* The moving-vehicle pulse -- an expanding, fading ring behind the
       glyph, the same "this one is live" cue Google Maps and friends use
       for a moving location dot. Only rendered while showHeading is true
       (map.ts's iconFor), so a halted or stale vehicle never gets one. */
    :host ::ng-deep .device-pin .pulse {
      position: absolute;
      inset: 0;
      margin: auto;
      width: calc(36px * var(--marker-scale, 1));
      height: calc(36px * var(--marker-scale, 1));
      border-radius: 50%;
      background: var(--pin-color);
      z-index: 0;
      pointer-events: none;
      animation: device-pin-pulse 1.6s ease-out infinite;
    }

    /* Google-style moving look: a steady translucent blue ring around the
       vehicle and a blue pulse that keeps blinking outward, while it moves. */
    :host ::ng-deep .device-pin.moving::before {
      content: '';
      position: absolute;
      inset: 0;
      margin: auto;
      width: calc(40px * var(--marker-scale, 1));
      height: calc(40px * var(--marker-scale, 1));
      border-radius: 50%;
      background: rgba(66, 133, 244, 0.18);
      border: 1.5px solid rgba(66, 133, 244, 0.5);
      z-index: 0;
      pointer-events: none;
    }

    :host ::ng-deep .device-pin.moving .pulse {
      background: #4285f4;
      animation-duration: 1.3s;
    }

    @keyframes device-pin-pulse {
      0% {
        transform: scale(0.6);
        opacity: 0.5;
      }
      100% {
        transform: scale(2);
        opacity: 0;
      }
    }

    /* Zoomed out, a pulse several times the vehicle's size is what reads
       as "the markers are still big" -- the heading caret alone says the
       vehicle is moving. */
    :host ::ng-deep .device-pin.compact .pulse {
      display: none;
    }

    /* No disc at all -- just the bare vehicle glyph. No border, no
       background, no circular (or any) frame around it in the resting
       state; see .selected .veh below for the one state that highlights
       it, and that traces the vehicle's own silhouette, not a shape of
       its own. */
    :host ::ng-deep .device-pin .disc {
      width: calc(46px * var(--marker-scale, 1));
      height: calc(46px * var(--marker-scale, 1));
      background: transparent;
      border: 0;
      display: grid;
      place-items: center;
      z-index: 2;
    }

    :host ::ng-deep .device-pin .veh {
      width: calc(32px * var(--marker-scale, 1));
      height: calc(32px * var(--marker-scale, 1));
      display: block;
      filter: drop-shadow(0 0 1px #fff) drop-shadow(0 0 1px #fff) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.35));
      transition: width 0.15s ease, height 0.15s ease, filter 0.15s ease;
    }

    /* A small heading caret above the vehicle, reinforcing the icon's own
       rotation rather than replacing it -- the top-down artwork already
       shows direction (windshield/headlights vs taillights), but a second,
       simpler cue reads faster at a glance across a busy fleet map. Full-size
       wrapper: rotating this spins the caret about the marker's centre,
       which is the point being reported, rather than around its own tip. */
    :host ::ng-deep .device-pin .dir {
      position: absolute;
      inset: 0;
      z-index: 1;
      pointer-events: none;
    }

    :host ::ng-deep .device-pin .dir i {
      position: absolute;
      top: 0;
      left: 50%;
      translate: -50% 0;
      width: 0;
      height: 0;
      border-left: calc(8px * var(--marker-scale, 1)) solid transparent;
      border-right: calc(8px * var(--marker-scale, 1)) solid transparent;
      border-bottom: calc(12px * var(--marker-scale, 1)) solid var(--pin-color);
      filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6));
    }

    /* Bigger and violet: findable at a glance among ten markers. The
       highlight is stacked drop-shadows on the glyph itself, not a box or
       ring around it -- each shadow is a soft copy of the vehicle's own
       silhouette, so the glow traces the actual logo shape rather than
       framing it in a circle. */
    :host ::ng-deep .device-pin.selected .disc {
      width: calc(57px * var(--marker-scale, 1));
      height: calc(57px * var(--marker-scale, 1));
    }

    :host ::ng-deep .device-pin.selected .veh {
      width: calc(41px * var(--marker-scale, 1));
      height: calc(41px * var(--marker-scale, 1));
      filter: drop-shadow(0 0 1.5px var(--pin-color)) drop-shadow(0 0 2.5px var(--pin-color))
        drop-shadow(0 3px 8px rgba(168, 85, 247, 0.55));
    }

    /* A parked-vehicle badge, corner-mounted so it never has to share the
       disc with the status colour or the selection ring. */
    :host ::ng-deep .device-pin .halted-badge {
      position: absolute;
      top: 1px;
      right: 1px;
      width: calc(22px * var(--marker-scale, 1));
      height: calc(22px * var(--marker-scale, 1));
      border-radius: 50%;
      background: #6366f1;
      border: 1.5px solid #fff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 1.5px;
      z-index: 3;
    }

    :host ::ng-deep .device-pin .halted-badge i {
      display: block;
      width: 2px;
      height: 8px;
      background: #fff;
      border-radius: 1px;
      font-style: normal;
    }

    /* The viewer's own position -- the familiar blue dot with a white
       collar, distinct from the vehicle markers by shape as well as size. */
    :host ::ng-deep .viewer-dot {
      display: block;
      width: 14px;
      height: 14px;
      margin: 2px;
      border-radius: 50%;
      background: #4285f4;
      border: 2.5px solid #fff;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
      box-sizing: border-box;
    }

    /* Small arrows along the trail, showing which way the journey ran. */
    :host ::ng-deep .trail-arrow {
      width: 0;
      height: 0;
      border-left: 4px solid transparent;
      border-right: 4px solid transparent;
      border-bottom: 7px solid currentColor;
      filter: drop-shadow(0 0 1.5px rgba(0, 0, 0, 0.8));
    }

    /* The dropped pin: the standard red teardrop, tip on the spot. */
    :host ::ng-deep .drop-pin {
      width: 22px;
      height: 30px;
      position: relative;
      filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.6));
    }

    :host ::ng-deep .drop-pin .head {
      position: absolute;
      inset: 0 0 auto;
      width: 22px;
      height: 22px;
      background: #ea4335;
      border: 2px solid #fff;
      border-radius: 50% 50% 50% 0;
      rotate: -45deg;
      box-sizing: border-box;
    }

    :host ::ng-deep .drop-pin::after {
      content: '';
      position: absolute;
      left: 50%;
      top: 7px;
      width: 7px;
      height: 7px;
      background: #fff;
      border-radius: 50%;
      translate: -50% 0;
    }

    /* A compact card: the title and details each take a full row, and the
       two actions share the last one side by side rather than stacking --
       that stacked pair was most of the card's height. */
    :host ::ng-deep .pin-popup {
      display: flex;
      flex-wrap: wrap;
      column-gap: 4px;
    }

    :host ::ng-deep .pin-popup .title,
    :host ::ng-deep .pin-popup dl {
      flex-basis: 100%;
    }

    :host ::ng-deep .pin-popup dl {
      display: grid;
      grid-template-columns: auto auto;
      gap: 0 10px;
      margin: 3px 0 0;
    }

    :host ::ng-deep .pin-popup dt {
      color: var(--text-muted);
    }

    :host ::ng-deep .pin-popup dd {
      color: var(--text);
      font-weight: 500;
    }

    :host ::ng-deep .pin-popup dd {
      margin: 0;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    :host ::ng-deep .pin-popup .title {
      font-weight: 600;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }

    :host ::ng-deep .pin-popup .popup-share {
      display: block;
      flex: 1 1 0;
      min-width: 0;
      white-space: nowrap;
      margin-top: 5px;
      padding: 3px 4px;
      border: 1px solid var(--border-strong);
      border-radius: 6px;
      background: color-mix(in srgb, var(--bg-raised-2) 70%, transparent);
      color: var(--text);
      font: inherit;
      font-size: 0.68rem;
      cursor: pointer;
      text-align: center;
      text-decoration: none;
      box-sizing: border-box;
    }

    :host ::ng-deep .pin-popup .popup-share:hover {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
    }

    /* The halted-duration label -- just the duration text under the marker,
       in the same amber as the pause badge on the disc so the two read as
       one fact rather than two separate indicators. Transparent and small:
       the badge on the disc already carries the "halted" signal, so this
       is a quiet caption, not a second badge competing with the map. */
    :host ::ng-deep .leaflet-tooltip.halt-label {
      background: transparent;
      border: 0;
      box-shadow: none;
      color: var(--idle);
      font-size: 0.6875rem;
      font-weight: 700;
      padding: 0;
      /* A solid white outline, not a blur -- legible against Streets'
         busy, varied-colour tiles (park green, road yellow, water blue),
         where a soft shadow alone washed out depending on what was
         underneath it. */
      text-shadow:
        -1px -1px 0 #fff,
        1px -1px 0 #fff,
        -1px 1px 0 #fff,
        1px 1px 0 #fff,
        0 1px 3px rgba(0, 0, 0, 0.5);
    }

    /* The speed tag by a moving vehicle (live map): the same quiet caption, in the accent colour. */
    :host ::ng-deep .leaflet-tooltip.halt-label.speed-label {
      color: var(--accent);
    }

    :host ::ng-deep .leaflet-tooltip.halt-label::before {
      display: none;
    }

    /* Trail heading arrows: small enough that a dense trail still reads as
       a route, with a soft shadow so they lift off the line beneath. */
    :host ::ng-deep .trail-heading {
      display: block;
      width: 12px;
      height: 12px;
      filter: drop-shadow(0 0.5px 1px rgba(0, 0, 0, 0.35));
    }

    /* Google-style teardrop pin for stops and trip ends: coloured head, white
       rim and centre dot, tip on the spot (bottom of the box). */
    :host ::ng-deep .stop-pin {
      width: 22px;
      height: 28px;
      position: relative;
      filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.5));
    }

    :host ::ng-deep .stop-pin::before {
      content: '';
      position: absolute;
      inset: 0 0 auto;
      width: 22px;
      height: 22px;
      background: var(--pin-fill, #ea4335);
      border: 2px solid #fff;
      border-radius: 50% 50% 50% 0;
      rotate: -45deg;
      box-sizing: border-box;
    }

    :host ::ng-deep .stop-pin::after {
      content: '';
      position: absolute;
      left: 50%;
      top: 7px;
      width: 7px;
      height: 7px;
      background: #fff;
      border-radius: 50%;
      translate: -50% 0;
    }
  `,
})
export class MapLeaflet implements AfterViewInit, OnDestroy {
  readonly markers = input<readonly MapMarker[]>([]);
  /** Google-style green start / red end pins at the trail's two ends. */
  readonly tripEnds = input(false);
  readonly track = input<MapTrack | null>(null);
  /** Thin per-vehicle lines drawn behind everything (the live map). */
  readonly trails = input<readonly MapTrail[]>([]);
  /** Historical fixes drawn as small dots along the trail, clickable. */
  readonly points = input<readonly MapPoint[]>([]);
  /** The dropped pin. Setting it pans the map to that spot. */
  readonly pin = input<MapPin | null>(null);
  /** The viewer's own position, drawn as the standard blue dot. */
  readonly viewer = input<{ lat: number; lng: number; accuracy: number } | null>(null);
  /** Marker to highlight and, when `follow` is set and `followId` is not
   * given, keep centred. */
  readonly selectedId = input<string | null>(null);
  /**
   * Which marker to keep centred when `follow` is set, if not `selectedId`
   * itself. Device-detail's single "current location" marker is never
   * `selected` -- that would repaint the blue puck violet, see
   * `iconFor` -- so it names the marker to follow during a trip replay
   * separately from highlighting one among several, which is what
   * `selectedId` is for on the fleet map.
   */
  readonly followId = input<string | null>(null);
  readonly follow = input(false);
  /**
   * Glide an existing marker to its new position (over about the time
   * between its updates, see marker-glide.ts) instead of snapping there --
   * for a poll or a live-socket push landing
   * every few seconds, a straight jump reads as the marker teleporting.
   * Off by default: a trip replay already drives the marker through dozens
   * of positions a second itself (device-detail.ts), and animating each of
   * those individually on top would only add a fixed lag between the
   * scrubber and what's on screen.
   */
  readonly animateMoves = input(false);
  /** Refit the viewport whenever the content changes. Off once a user pans. */
  readonly autoFit = input(true);
  /**
   * Frame only the vehicles that are moving, while any are -- the fleet
   * map's "show me what is happening" rather than "show me everything",
   * where one lorry parked in another state shrank the three on the road
   * to dots. With nothing moving it frames them all, as before.
   */
  readonly focusMoving = input(false);
  /**
   * Whether this engine is the one on screen. Both stay mounted (see
   * shared/map/map.ts), and a hidden pane sees no resize, so this is the
   * only signal that it is time to re-measure and re-frame.
   */
  readonly active = input(true);
  readonly zoom = input(13);
  /** Multiplies every marker's size (65px box at 1). The dashboard's small
   * "current location" card passes a smaller value than the full-screen
   * live map -- vehicles that overlap and become unreadable in a compact
   * view read fine once the map has real room. */
  readonly markerScale = input(1);
  /** Geofence boundaries, in their own pane beneath trails and vehicles. */
  readonly geofences = input<readonly Geofence[]>([]);
  /** Whether the trail has per-fix points -- each carries its own heading
   * arrow then, so the sparse along-the-line arrows are left out. */
  private readonly hasPoints = computed(() => this.points().length > 0);
  /** The zoom, for sizing vehicle markers -- see markerZoomScale. */
  private readonly zoomLevel = signal(16);
  /** Vehicle marker size: the page's own scale times the zoom's, floored.
   * A computed, so markers only rebuild when the size actually steps. */
  private readonly scale = computed(() =>
    effectiveMarkerScale(this.markerScale(), this.zoomLevel()),
  );

  readonly markerClick = output<string>();
  readonly pointClick = output<number>();
  /** The map's zoom level whenever it changes (and once at the start), for drawing that depends on it. */
  readonly zoomChange = output<number>();

  private readonly canvas = viewChild.required<ElementRef<HTMLDivElement>>('canvas');
  private readonly theme = inject(Theme);
  private readonly language = inject(Language);
  private readonly mapFallback = inject(MapFallback);
  /** Decides when the basemap on screen has failed for good; reset whenever the basemap changes. */
  private fallback: TileFallback | null = null;
  /** Set while the fallback itself switches basemaps, so it is not read as the viewer's choice. */
  private fallbackSwitching = false;
  protected readonly ready = signal(false);

  private leaflet?: typeof import('leaflet');
  private map?: LeafletMap;
  private markerLayer?: LayerGroup;
  private trackLayer?: LayerGroup;
  private trailsLayer?: LayerGroup;
  private readonly pins = new Map<string, Marker>();
  /** Last icon appearance per marker, so an unchanged icon is not rebuilt. */
  private readonly iconKeys = new Map<string, string>();
  /** In-flight `animateMoves` glide per marker id, so a second update landing
   * before the first one finishes replaces it instead of racing it. */
  private readonly moveFrames = new Map<string, number>();
  /** How long each vehicle's next glide takes: about the time between its updates. */
  private readonly glide = new GlidePlanner();
  private lines: Polyline[] = [];
  private endpoints: CircleMarker[] = [];
  private pointLayer?: LayerGroup;
  /** The route's chevrons, laid out in screen pixels and so redrawn on every zoom. */
  private arrowLayer?: LayerGroup;
  /** The stretches the route line was drawn through, for the chevrons. */
  private routes: [number, number][][] = [];
  private pinLayer?: LayerGroup;
  private geofenceLayer?: LayerGroup;
  private viewerLayer?: LayerGroup;
  private dropped?: Marker;
  /** Fit once on first data even when autoFit is off, so the map is not at 0,0. */
  private hasFitted = false;
  /**
   * Whether framing centres on the one vehicle this map is about (close
   * enough to see which street it is on) rather than on everything drawn.
   * Off to begin with, so a history page opens on the whole route; the
   * focus button flips it, see toggleFocus.
   */
  private focusVehicle = false;
  private readonly cleanups: (() => void)[] = [];
  private readonly baseLayers: Record<string, Layer> = {};
  /**
   * The basemap on screen. A signal underneath so the trail can restyle
   * when it changes (see trailColors); read untracked through the accessor
   * so the code that picks a basemap never subscribes to its own writes.
   */
  private readonly baseName = signal('');
  private get currentBase(): string {
    return untracked(this.baseName);
  }
  private set currentBase(name: string) {
    this.baseName.set(name);
  }
  private userPickedBase = false;
  private applyingTheme = false;
  /** True once the viewer pans or zooms; auto-fit then leaves them alone. */
  private userMovedMap = false;
  /** Set around our own view changes, so they are not read as viewer input. */
  private movingProgrammatically = false;
  private programmaticTimer: ReturnType<typeof setTimeout> | undefined;
  /** followTo's throttle on `moveend` -- see there. */
  private lastFollowSettle = 0;
  private followSettleTimer: ReturnType<typeof setTimeout> | undefined;

  /** A stable key for "has the marker set changed in a way that needs a refit". */
  private readonly fitKey = computed(() => {
    // Deliberately NOT the marker positions. A replaying vehicle moves every
    // tick, and keying the fit on its coordinates re-zoomed the map on every
    // frame -- so any zoom the viewer had chosen was thrown away a fraction
    // of a second later. What defines the extent worth fitting is the set of
    // devices and the trail, both of which are stable while a replay runs.
    // Under focusMoving the moving vehicles' positions are part of it,
    // coarsely (3 places is about 100 m): what is framed is them, so the
    // frame has to keep up as they drive, without refitting every metre.
    const ids = this.framed()
      .map((marker) =>
        this.focusMoving() && marker.moving
          ? `${marker.id}@${marker.lat.toFixed(3)},${marker.lng.toFixed(3)}`
          : marker.id,
      )
      .join('|');
    const line = this.track()?.points;
    const extent = line?.length
      ? `${line.length}:${line[0][0].toFixed(4)},${line[0][1].toFixed(4)}`
      : '0';
    return `${ids}#${extent}`;
  });

  constructor() {

    effect(() => {
      this.markers();
      this.selectedId();
      this.scale();
      this.theme.accent();
      if (this.ready()) {
        this.syncMarkers();
      }
    });

    effect(() => {
      this.trails();
      if (this.ready()) {
        this.syncTrails();
      }
    });

    effect(() => {
      this.track();
      this.theme.resolved();
      this.hasPoints();
      if (this.ready()) {
        this.syncTrack();
      }
    });

    // Following a vehicle starts by closing in on it. Play on a day-long
    // route used to keep the whole route in frame, with the vehicle a dot
    // crawling across it; pressing play is asking to watch the vehicle.
    // Only where there is one vehicle the map is about (focusTarget) -- on
    // the fleet map, follow keeps whatever zoom the viewer chose.
    // Tiles are fetched only as they come into view -- never ahead along a
    // route: OpenStreetMap's tile policy forbids downloading tiles before
    // they are shown, and Esri's terms are no looser.

    let following = false;
    effect(() => {
      const follow = this.follow();
      const ready = this.ready();
      untracked(() => {
        if (ready && follow && !following && this.focusTarget()) {
          this.userMovedMap = false;
          this.focusVehicle = true;
          this.fit();
        }
        following = ready && follow;
      });
    });

    effect(() => {
      const key = this.fitKey();
      if (!this.ready() || !key) {
        return;
      }
      // Never wrestle the viewer for the viewport: once they have zoomed or
      // panned, the only automatic fit left is the very first one.
      if (!this.hasFitted || (this.autoFit() && !this.userMovedMap)) {
        this.fit();
      }
    });

    effect(() => {
      if (!this.active() || !this.ready()) {
        return;
      }
      this.map?.invalidateSize();
      if (this.autoFit() && !this.userMovedMap) {
        this.fit();
      }
    });

    effect(() => {
      const id = this.followId() ?? this.selectedId();
      // Reading markers() *tracked* -- not just selectedId()/follow() -- is
      // what makes follow track a moving vehicle rather than recentring once
      // when it is selected and then never again: a trip replay rewrites
      // this signal every animation frame, and the camera should go with it.
      //
      // Under animateMoves it is read untracked instead, because there the
      // camera is carried along by the glide itself (see animateMarkerTo).
      // Repanning from here on every update would jump the camera to the
      // raw, un-glided endpoint a whole second ahead of the vehicle it is
      // supposed to be following. Untracked still leaves this effect running
      // on a follow/selection change, which has to recentre immediately --
      // waiting for the next fix to land would leave the toggle looking dead.
      const markers = this.animateMoves() ? untracked(this.markers) : this.markers();
      if (!this.ready() || !this.follow() || !id) {
        return;
      }
      const marker = markers.find((m) => m.id === id);
      if (marker) {
        // Never animated: at replay's frame rate a fresh 250ms pan
        // animation started every 16ms cancels the one before it and the
        // map judders. The motion is already smooth because the positions
        // themselves arrive smoothly.
        this.followTo(marker.lat, marker.lng);
      }
    });

    effect(() => {
      this.points();
      this.theme.resolved();
      if (this.ready()) {
        this.syncPoints();
      }
    });

    effect(() => {
      this.theme.resolved();
      if (this.ready()) {
        this.applyThemeBasemap();
      }
    });

    effect(() => {
      this.viewer();
      if (this.ready()) {
        this.syncViewer();
      }
    });

    // Dropping a pin also moves the map to it: the point of clicking a row
    // in the history table is to see where that fix was, and a pin placed
    // off-screen answers nothing.
    effect(() => {
      this.geofences();
      if (this.ready()) {
        this.syncGeofences();
      }
    });

    effect(() => {
      const pin = this.pin();
      if (!this.ready()) {
        return;
      }
      this.syncPin();
      if (pin) {
        const map = this.map!;
        this.programmatic(() =>
          map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 15), { animate: true }),
        );
      }
    });
  }

  /**
   * ngAfterViewInit rather than afterNextRender: this component is created
   * and destroyed whenever the engine switcher flips, and afterNextRender
   * ties its callback to the application's next render pass, which is not
   * guaranteed for an instance created after the app has settled -- the
   * second and later mounts never initialised at all.
   *
   * Catching rather than `void`: init is async, so anything it throws would
   * otherwise become an unhandled rejection that never reaches the console
   * and leaves the map silently stuck on "Loading map...".
   */
  ngAfterViewInit(): void {
    this.init().catch((error: unknown) => console.error('[map] init failed:', error));
  }

  ngOnDestroy(): void {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    clearTimeout(this.programmaticTimer);
    clearTimeout(this.followSettleTimer);
    for (const frame of this.moveFrames.values()) {
      cancelAnimationFrame(frame);
    }
    this.moveFrames.clear();
    this.map?.remove();
    this.map = undefined;
    this.pins.clear();
  }

  private async init(): Promise<void> {
    // Leaflet ships as UMD, not ESM. Its .d.ts describes named exports
    // (`L.map`, `L.tileLayer`, ...), so this typechecks either way -- but
    // the production build's chunk for a *dynamic* import of it exposes
    // only `{ default: <the UMD object> }`, no named exports, while `ng
    // serve`'s dev bundling flattens it onto the namespace object directly.
    // Unwrapped, the prod build throws "e.map is not a function" the
    // moment the map tries to render -- caught here instead of per-build.
    const mod = await import('leaflet');
    const L = (mod as unknown as { default?: typeof mod }).default ?? mod;
    this.leaflet = L;

    const map = L.map(this.canvas().nativeElement, {
      zoomControl: true,
      touchZoom: true,
      attributionControl: true,
      preferCanvas: true,
      // Quarter steps, so fitting a route can settle as close as it fits --
      // with whole steps only it often landed a full level further out
      // than MapLibre (20 km across instead of 10) for the same trail.
      // The +/- buttons still move a whole level.
      zoomSnap: 0.25,
    }).setView([20, 0], 2);

    for (const basemap of AVAILABLE_BASEMAPS) {
      const tiles = cachedTileLayer(L, basemap.url, {
        maxZoom: basemap.maxZoom,
        maxNativeZoom: basemap.maxNativeZoom,
        attribution: basemap.attribution,
        ...MOVING_TILE_OPTIONS,
      });
      // Streets is raw tile.openstreetmap.org, which actively blocks
      // traffic it flags (confirmed "Access denied" from it directly while
      // testing this app's own deployment); any free provider can do the
      // same one day. A run of failed tiles on the basemap on screen moves
      // on to the next source in its chain (see tile-fallback.ts) instead
      // of leaving broken tiles with no way out short of the layer switcher.
      tiles.on('tileload', () => this.onTile(basemap.name, 'ok'));
      tiles.on('tileerror', () => this.onTile(basemap.name, 'fail'));
      // Esri's Canvas basemaps ship their place names as a separate
      // transparent layer, so the two travel together as one choice.
      this.baseLayers[basemap.name] = basemap.labels
        ? L.layerGroup([
            tiles,
            cachedTileLayer(L, basemap.labels, {
              maxZoom: basemap.maxZoom,
              maxNativeZoom: basemap.maxNativeZoom,
              ...MOVING_TILE_OPTIONS,
            }),
          ])
        : tiles;
    }
    this.currentBase = this.basemapForTheme();
    this.baseLayers[this.currentBase].addTo(map);
    // The chain of the basemap we would have opened on, carried on from where we did open (a remembered
    // fallback must not hand over to the very source that just failed).
    const openingChain = leafletChain(this.preferredBase(), this.customName());
    this.fallback = new TileFallback(openingChain, Math.max(openingChain.indexOf(this.currentBase), 0));
    const layersControl = L.control.layers(this.baseLayers, undefined, { position: 'topright' }).addTo(map);
    // Say what the maps cost: nothing, but satellite and terrain use more mobile data.
    const list = layersControl.getContainer()?.querySelector('.leaflet-control-layers-list');
    if (list) {
      const note = document.createElement('div');
      note.textContent = this.language.t('native.map.freeNote');
      note.style.cssText = 'font-size:11px;opacity:.7;max-width:190px;margin-top:6px;line-height:1.3';
      list.appendChild(note);
    }
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

    // Leaflet fires the same events for our view changes and the viewer's,
    // so a flag around ours is the only way to tell them apart.
    const updateHaltLabelSizes = () => {
      const zoom = map.getZoom();
      for (const [, pin] of this.pins) {
        const tooltip = pin.getTooltip();
        const el = tooltip?.getElement();
        if (el) {
          el.style.fontSize = `${haltLabelFontSize(zoom, el.textContent?.length ?? 0)}rem`;
        }
      }
      for (const layer of this.pointLayer?.getLayers?.() ?? []) {
        const tooltip = layer instanceof L.Tooltip ? layer : null;
        const el = tooltip?.getElement();
        if (el && el.classList.contains('halt-label')) {
          el.style.fontSize = `${haltLabelFontSize(zoom, el.textContent?.length ?? 0)}rem`;
        }
      }
    };
    // Leaflet's zoomstart can arrive while the replay's programmatic-pan
    // guard is active. Detect a two-finger gesture at the DOM boundary so
    // replay follow cannot keep moving the pane underneath a pinch zoom.
    const markManualTouchZoom = (event: TouchEvent) => {
      if (event.touches.length >= 2) {
        this.userMovedMap = true;
      }
    };
    const mapContainer = map.getContainer();
    mapContainer.addEventListener('touchstart', markManualTouchZoom, { passive: true });
    map.on('unload', () => mapContainer.removeEventListener('touchstart', markManualTouchZoom));

    map.on('zoomstart dragstart', () => {
      if (!this.movingProgrammatically) {
        this.userMovedMap = true;
      }
    });
    map.on('zoom', updateHaltLabelSizes);
    // Vehicles shrink as the view widens (and grow back going in); only a
    // change of step rebuilds the icons, via the scale in syncMarkers' key.
    const updateZoomScale = () => {
      this.zoomLevel.set(map.getZoom());
      this.zoomChange.emit(map.getZoom());
    };
    map.on('zoomend', updateZoomScale);
    updateZoomScale();

    map.on('baselayerchange', (event: { name?: string }) => {
      if (event.name) {
        this.currentBase = event.name;
      }
      if (this.fallbackSwitching) {
        // Our own switch along the chain: not a choice, and the chain carries on from here.
        return;
      }
      if (event.name) {
        this.resetFallback(event.name);
      }
      // A basemap the user picked themselves is theirs to keep: after this,
      // switching the app between light and dark leaves the map alone.
      if (!this.applyingTheme) {
        this.userPickedBase = true;
      }
    });

    this.addFullscreenControl(L, map);

    // Vector layers stack in the order they were added, so a fence loaded
    // after the trail would cover it. A pane of its own under the overlay
    // pane (z-index 400) keeps every fence beneath trails and vehicles.
    map.createPane(GEOFENCE_PANE).style.zIndex = '350';
    this.geofenceLayer = L.layerGroup().addTo(map);
    this.trailsLayer = L.layerGroup().addTo(map);
    this.trackLayer = L.layerGroup().addTo(map);
    this.arrowLayer = L.layerGroup().addTo(map);
    this.pointLayer = L.layerGroup().addTo(map);
    const updatePinScale = () =>
      map.getContainer().style.setProperty('--park-pin-scale', String(parkPinScale(map.getZoom() - 1)));
    updatePinScale();
    map.on('zoom', updatePinScale);
    map.on('zoomend', () => this.syncArrows());
    this.markerLayer = L.layerGroup().addTo(map);
    this.pinLayer = L.layerGroup().addTo(map);
    this.viewerLayer = L.layerGroup().addTo(map);
    this.map = map;
    this.ready.set(true);
    this.syncGeofences();

    // Leaflet measures the container on creation; if the map was laid out
    // after that (a flex parent settling, a hidden tab) it reads zero and
    // renders one grey tile until told to look again. A single rAF is not
    // enough -- the container can settle later still, and a stale size lays
    // tiles out at the wrong offsets rather than merely blanking them.
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(this.canvas().nativeElement);
    this.cleanups.push(() => observer.disconnect());
  }

  /**
   * Fullscreen, via the browser's own API rather than a plugin -- a tracking
   * map is something people put on a wall screen, and the alternative is a
   * dependency for six lines of code.
   */
  private addFullscreenControl(L: typeof import('leaflet'), map: LeafletMap): void {
    const host = (this.canvas().nativeElement.parentElement ??
      this.canvas().nativeElement) as HTMLElement;

    const Control = L.Control.extend({
      options: { position: 'topright' as const },
      onAdd: () => {
        const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control fullscreen-control');
        const button = L.DomUtil.create('a', '', container) as HTMLAnchorElement;
        button.href = '#';
        button.title = 'Toggle fullscreen';
        button.setAttribute('role', 'button');
        button.innerHTML = '⛶';
        L.DomEvent.on(button, 'click', (event) => {
          L.DomEvent.stop(event);
          if (document.fullscreenElement) {
            void document.exitFullscreen();
          } else {
            void host.requestFullscreen?.().catch(() => {
              /* denied by the browser; nothing useful to say */
            });
          }
        });
        return container;
      },
    });
    map.addControl(new Control());

    // Leaflet has to re-measure after the viewport size changes.
    const onFullscreenChange = () => setTimeout(() => map.invalidateSize(), 60);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    this.cleanups.push(() => document.removeEventListener('fullscreenchange', onFullscreenChange));
  }

  /**
   * Picked by the basemap under the trail, not by the app theme: the map
   * opens on light Streets in dark mode too, and there the dark theme's
   * pale cyan all but vanished. The pale set is for dark imagery only.
   */
  private trailColors() {
    return ['Dark', 'Satellite'].includes(this.baseName()) ? TRAIL.dark : TRAIL.light;
  }

  /** The basemap that matches the app's current light/dark setting. */
  private basemapForTheme(): string {
    // A configured basemap wins over theme matching: it is the one the
    // operator chose, and there is only one of it.
    // Otherwise Streets in either theme, by request: its road and place
    // names are what people navigate by, and Dark stays one tap away in the
    // switcher. Unless it failed in the last 30 minutes: then whatever
    // worked instead, so a reload does not open on the blocked source.
    const preferred = this.preferredBase();
    const chain = leafletChain(preferred, this.customName());
    return rememberedSource(this.mapFallback.store, preferred, Date.now(), chain) ?? preferred;
  }

  private preferredBase(): string {
    return environment.mapTile.url ? AVAILABLE_BASEMAPS[0].name : DEFAULT_BASEMAP;
  }

  private customName(): string | null {
    return environment.mapTile.url ? AVAILABLE_BASEMAPS[0].name : null;
  }

  /** A fresh chain starting at `name` (the basemap now on screen). */
  private resetFallback(name: string): void {
    const chain = leafletChain(name, this.customName());
    this.fallback = new TileFallback(chain);
  }

  /** One tile of the basemap `name` loaded or failed. Only the basemap on screen counts. */
  private onTile(name: string, event: TileEvent): void {
    // Not a blocked source: the phone is simply offline. Nothing to switch to.
    if (name !== this.currentBase || !this.fallback || (event !== 'ok' && navigator.onLine === false)) {
      return;
    }
    const next = this.fallback.report(event, Date.now());
    if (next && this.baseLayers[next]) {
      console.warn(`Basemap ${name} is not loading (likely blocked) -- switching to ${next}.`);
      rememberSource(this.mapFallback.store, this.fallback.chain[0], next, Date.now());
      this.fallbackSwitching = true;
      try {
        this.forceBasemap(next);
      } finally {
        this.fallbackSwitching = false;
      }
      this.mapFallback.announce(next);
    }
  }

  /**
   * Follow the app's theme, unless the user has chosen a basemap. A dark UI
   * around a bright white map is the tell of a dashboard that bolted dark
   * mode on afterwards.
   */
  private applyThemeBasemap(): void {
    const map = this.map;
    if (!map || this.userPickedBase) {
      return;
    }
    const wanted = this.basemapForTheme();
    if (wanted === this.currentBase) {
      return;
    }
    this.applyingTheme = true;
    this.baseLayers[this.currentBase]?.remove();
    this.baseLayers[wanted]?.addTo(map);
    this.currentBase = wanted;
    this.applyingTheme = false;
  }

  /**
   * Switches the active basemap unconditionally -- unlike applyThemeBasemap,
   * ignores userPickedBase, since a layer that's actually broken (blocked
   * tile server) should not stay selected just because someone chose it
   * deliberately before it started failing.
   */
  private forceBasemap(name: string): void {
    const map = this.map;
    if (!map || name === this.currentBase || !this.baseLayers[name]) {
      return;
    }
    this.baseLayers[this.currentBase]?.remove();
    this.baseLayers[name].addTo(map);
    this.currentBase = name;
  }

  private syncMarkers(): void {
    const L = this.leaflet;
    if (!L || !this.markerLayer) {
      return;
    }

    const selected = this.selectedId();
    const incoming = this.markers();
    const seen = new Set<string>();

    for (const marker of incoming) {
      seen.add(marker.id);
      const isSelected = marker.id === selected;
      // What the icon's appearance actually depends on. Replay moves a
      // marker sixty times a second, and setIcon rebuilds its DOM element
      // every call -- rebuilding an identical icon per frame is wasted work
      // that also drops the CSS transition mid-flight. Position is not in
      // the key: moving a marker does not change how it looks.
      const iconKey = `${marker.status}|${marker.kind ?? 'device'}|${marker.icon ?? ''}|${
        marker.courseDeg === null || marker.courseDeg === undefined
          ? 'x'
          : Math.round(marker.courseDeg)
      }|${isSelected}|${!!marker.halted}|${!!marker.livePulse}|${this.scale()}`;
      const existing = this.pins.get(marker.id);

      if (existing) {
        // Move and restyle in place: recreating markers every poll makes the
        // map blink and drops any open popup.
        if (this.animateMoves()) {
          this.animateMarkerTo(existing, marker.id, marker.lat, marker.lng);
        } else {
          // A glide left over from before (the vehicle page going from its
          // live position into a replay) would fight these per-frame moves.
          this.stopAnimating(marker.id);
          existing.setLatLng([marker.lat, marker.lng]);
        }
        if (this.iconKeys.get(marker.id) !== iconKey) {
          existing.setIcon(this.iconFor(marker, isSelected));
          existing.setZIndexOffset(isSelected ? 900 : 0);
          this.iconKeys.set(marker.id, iconKey);
        }
        // Only worth rebuilding while someone is reading it.
        if (existing.isPopupOpen()) {
          existing.setPopupContent(popupFor(marker));
        }
        this.syncHaltedLabel(existing, marker);
      } else {
        const pin = L.marker([marker.lat, marker.lng], {
          icon: this.iconFor(marker, isSelected),
          title: marker.label,
          zIndexOffset: isSelected ? 900 : 0,
        })
          .bindPopup(popupFor(marker))
          .on('click', () => this.markerClick.emit(marker.id));
        pin.addTo(this.markerLayer);
        this.pins.set(marker.id, pin);
        this.iconKeys.set(marker.id, iconKey);
        this.syncHaltedLabel(pin, marker);
      }
    }

    for (const [id, pin] of this.pins) {
      if (!seen.has(id)) {
        pin.remove();
        this.pins.delete(id);
        this.iconKeys.delete(id);
        this.stopAnimating(id);
        this.glide.forget(id);
      }
    }
  }

  private stopAnimating(id: string): void {
    const frame = this.moveFrames.get(id);
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      this.moveFrames.delete(id);
    }
  }

  /**
   * Glide `pin` from wherever it currently sits to `(lat, lng)` instead of
   * jumping there -- the `animateMoves` alternative to `setLatLng` -- at an
   * even pace over about the time between this vehicle's updates
   * (marker-glide.ts), so it keeps travelling rather than darting and
   * waiting. A fix that lands mid-glide starts the next glide from wherever
   * the marker has got to. Also
   * carries the followed camera along the same path, frame for frame, which
   * is why the follow effect above reads markers() untracked in this mode:
   * left tracked it would repan straight to the un-glided endpoint and
   * arrive a second ahead of the vehicle it is supposed to be tracking.
   */
  private animateMarkerTo(pin: Marker, id: string, lat: number, lng: number): void {
    const from = pin.getLatLng();
    if (from.lat === lat && from.lng === lng) {
      return;
    }
    this.stopAnimating(id);

    const { lat: fromLat, lng: fromLng } = from;
    const start = performance.now();
    const duration = this.glide.durationFor(id, metresBetween(fromLat, fromLng, lat, lng), start);
    const follow = this.follow() && (this.followId() ?? this.selectedId()) === id;
    if (duration <= 0) {
      pin.setLatLng([lat, lng]);
      if (follow) {
        this.followTo(lat, lng);
      }
      return;
    }

    const step = (now: number) => {
      // Even pace: a vehicle on the road does not slow into every fix.
      const t = Math.min(1, (now - start) / duration);
      const nextLat = fromLat + (lat - fromLat) * t;
      const nextLng = fromLng + (lng - fromLng) * t;
      pin.setLatLng([nextLat, nextLng]);
      if (follow) {
        this.followTo(nextLat, nextLng);
      }
      if (t < 1) {
        this.moveFrames.set(id, requestAnimationFrame(step));
      } else {
        this.moveFrames.delete(id);
      }
    };
    this.moveFrames.set(id, requestAnimationFrame(step));
  }

  /**
   * A permanent label under a halted marker showing how long it has been
   * parked, so that reads at a glance -- the badge on the icon says "this
   * one is halted", not "for how long", and finding that out otherwise
   * meant clicking every marker's popup one at a time.
   *
   * Kept separate from the icon rebuild in syncMarkers: the duration ticks
   * up every poll, and rebuilding the whole divIcon that often would blink
   * the marker for no visual reason -- a tooltip's text updates in place.
   */
  private syncHaltedLabel(pin: Marker, marker: MapMarker): void {
    // The halted duration, or -- on the live map -- the speed of a moving vehicle.
    const caption = markerCaption(marker, (minutes) =>
      this.language.t('map.haltedFor', { duration: formatDurationMin(minutes) }),
    );
    if (!caption) {
      if (pin.getTooltip()) {
        pin.unbindTooltip();
      }
      return;
    }
    const text = caption.text;
    const tooltip = pin.getTooltip();
    if (tooltip) {
      // A replay calls this every frame: rebuild the text only when it changes.
      if (tooltip.getContent() !== text) {
        tooltip.setContent(text);
      }
      const el = tooltip.getElement();
      if (el) {
        const fontSize = `${haltLabelFontSize(this.map?.getZoom?.() ?? 13, text.length)}rem`;
        if (el.style.fontSize !== fontSize) {
          el.style.fontSize = fontSize;
        }
        el.classList.toggle('speed-label', caption.kind === 'speed');
      }
    } else {
      const tooltipOptions = {
        permanent: true,
        direction: 'bottom' as const,
        offset: [0, 12] as [number, number],
        className: caption.kind === 'speed' ? 'halt-label speed-label' : 'halt-label',
      };
      pin.bindTooltip(text, tooltipOptions);
      const el = pin.getTooltip()?.getElement();
      if (el) {
        el.style.fontSize = `${haltLabelFontSize(this.map?.getZoom?.() ?? 13, text.length)}rem`;
      }
    }
  }

  /** Thin lines for every vehicle that has moved since the map was opened, behind the selected trail. */
  private syncTrails(): void {
    const L = this.leaflet;
    if (!L || !this.trailsLayer) {
      return;
    }
    this.trailsLayer.clearLayers();
    for (const trail of this.trails()) {
      if (trail.points.length < 2) {
        continue;
      }
      L.polyline(
        trail.points.map((p) => [p[0], p[1]] as [number, number]),
        { color: trail.color, weight: 3, opacity: 0.75, lineJoin: 'round', lineCap: 'round', interactive: false },
      ).addTo(this.trailsLayer);
    }
  }

  private syncTrack(): void {
    const L = this.leaflet;
    if (!L || !this.trackLayer) {
      return;
    }

    // Clear the whole layer rather than the line and endpoints by name: the
    // trail also carries direction arrows now, and removing members one by
    // one leaves anything not listed to accumulate on every refresh.
    this.trackLayer.clearLayers();
    this.lines = [];

    const track = this.track();
    if (!track || track.points.length < 2) {
      this.routes = [];
      this.arrowLayer?.clearLayers();
      return;
    }

    const points = track.points.map((p) => [p[0], p[1]] as [number, number]);
    const palette = this.trailColors();

    if (this.tripEnds()) {
      // The app's green and red teardrops, tip on the spot.
      const pin = (point: [number, number], url: string) =>
        L.marker(point, {
          icon: L.icon({ iconUrl: url, iconSize: [24, 32], iconAnchor: [12, 32] }),
          interactive: false,
          keyboard: false,
          zIndexOffset: 400,
        }).addTo(this.trackLayer!);
      pin(points[0], historyMarkUrl('start'));
      pin(points[points.length - 1], historyMarkUrl('end'));
    }

    // One polyline per stretch the device actually reported through, rather
    // than one line through everything it ever sent. Where the data breaks
    // -- signal lost, battery flat -- a solid line would assert a journey
    // nobody saw, and a road-snapped one would assert a specific route.
    const breaks = new Set(track.gaps ?? []);
    const segments: [number, number][][] = [];
    let current: [number, number][] = [];
    points.forEach((point, index) => {
      if (breaks.has(index) && current.length) {
        segments.push(current);
        current = [];
      }
      current.push(point);
    });
    if (current.length) {
      segments.push(current);
    }

    // A single ping isn't a route -- there's no second point to draw a line
    // to, so it has no shape to assert one way or the other. Drop it before
    // both passes below: left in, it would still anchor a dashed "gap"
    // connector on either side, bridging into a lone point as if it were a
    // real stretch of trail rather than one reading with nothing to join it.
    const routes = segments.filter((segment) => segment.length >= 2);

    // As the app draws it: a white casing under a solid line.
    for (const segment of routes) {
      L.polyline(segment, {
        color: ROUTE_CASING_COLOR,
        weight: ROUTE_CASING_WIDTH,
        opacity: 1,
        lineJoin: 'round',
        lineCap: 'round',
        interactive: false,
      }).addTo(this.trackLayer);
    }
    for (const segment of routes) {
      this.lines.push(
        L.polyline(segment, {
          color: track.color ?? palette.line,
          weight: ROUTE_WIDTH,
          opacity: 1,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(this.trackLayer),
      );
    }

    // The unknown stretches themselves: dashed, dimmer, and deliberately
    // straight. Straight is the honest shape -- it is the one line that
    // claims nothing about which roads were used.
    for (let i = 1; i < routes.length; i++) {
      const from = routes[i - 1][routes[i - 1].length - 1];
      const to = routes[i][0];
      L.polyline([from, to], {
        color: GAP_COLOR,
        weight: GAP_WIDTH,
        opacity: 1,
        dashArray: '6 6',
        lineJoin: 'round',
      })
        .bindTooltip('No positions received along here')
        .addTo(this.trackLayer);
    }

    // Which way the route went: the app's chevrons along the line, laid out
    // by screen distance and so redrawn on each zoom (syncArrows).
    this.routes = routes;
    this.syncArrows();

    // Where the trail starts and ends, so a loop is readable -- unless the
    // trip's teardrop pins already say it.
    if (this.tripEnds()) {
      this.endpoints = [];
      return;
    }
    const [start] = points;
    const end = points[points.length - 1];
    this.endpoints = [
      L.circleMarker(start, {
        radius: 5,
        color: palette.outline,
        weight: 2,
        fillColor: '#94a3b8',
        fillOpacity: 1,
      })
        .bindTooltip('Start of trail')
        .addTo(this.trackLayer),
      L.circleMarker(end, {
        radius: 5,
        color: palette.outline,
        weight: 2,
        fillColor: palette.line,
        fillOpacity: 1,
      })
        .bindTooltip('Most recent position')
        .addTo(this.trackLayer),
    ];
  }

  /**
   * A chevron every ARROW_SPACING_PX screen pixels along the route, turned
   * with it, as the app's line-placed symbols are -- and none when zoomed far
   * out. Only those on or near the screen are drawn.
   */
  private syncArrows(): void {
    const L = this.leaflet;
    const map = this.map;
    if (!L || !map || !this.arrowLayer) {
      return;
    }
    this.arrowLayer.clearLayers();
    // Leaflet's zoom runs one above MapLibre's for the same view.
    if (!this.track() || map.getZoom() - 1 < ARROW_MIN_ZOOM) {
      return;
    }
    const view = map.getPixelBounds().pad(0.2);
    const icon = historyMarkUrl('chevron');
    for (const route of this.routes) {
      let carried = ARROW_SPACING_PX / 2;
      for (let i = 1; i < route.length; i++) {
        const a = map.project(route[i - 1]);
        const b = map.project(route[i]);
        const length = a.distanceTo(b);
        if (!length) {
          continue;
        }
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        let at = ARROW_SPACING_PX - carried;
        while (at <= length) {
          const t = at / length;
          const point = L.point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
          if (view.contains(point)) {
            L.marker(map.unproject(point), {
              interactive: false,
              keyboard: false,
              icon: L.divIcon({
                className: '',
                html: `<img src="${icon}" alt="" style="width:12px;height:12px;max-width:none;display:block;rotate:${Math.round(angle)}deg">`,
                iconSize: [12, 12],
                iconAnchor: [6, 6],
              }),
            }).addTo(this.arrowLayer);
          }
          at += ARROW_SPACING_PX;
        }
        carried = length - (at - ARROW_SPACING_PX);
      }
    }
  }

  /**
   * The trail's individual fixes. Canvas-rendered circle markers, because a
   * few hundred DOM nodes on a panning map is the difference between smooth
   * and not -- see `preferCanvas` on the map itself.
   */
  private syncPoints(): void {
    const L = this.leaflet;
    if (!L || !this.pointLayer) {
      return;
    }
    this.pointLayer.clearLayers();

    const palette = this.trailColors();
    const points = this.points();
    points.forEach((point, index) => {
      // An invisible, generous hit target under each mark. The marks are
      // deliberately small so a dense trail reads as a route rather than a
      // string of beads, and nobody can reliably click a 10px arrow -- so the
      // target is sized for a fingertip and the mark is sized for the eye.
      // A hair of opacity rather than none: a shape with nothing painted is
      // not hit-tested by the SVG renderer.
      const hit = L.circleMarker([point.lat, point.lng], {
        radius: 10,
        stroke: false,
        fillColor: palette.dot,
        fillOpacity: 0.01,
        bubblingMouseEvents: false,
      }).on('click', () => this.pointClick.emit(point.id));

      // As on the MapLibre map and in the app: a halt is a blue P pin with
      // its duration above it (a capsule when long or merged), and the other
      // fixes are only hover and click targets -- the line and its chevrons
      // already show the way.
      if (point.haltedMinutes != null) {
        const { element, anchor } = haltMarkElement(
          formatDurationMin(point.haltedMinutes),
          point.haltedCount,
          point.haltedMinutes,
        );
        // A zero-size icon whose content is shifted onto the spot, so the
        // anchor holds whatever the caption's width.
        element.style.position = 'absolute';
        element.style.left = '0';
        element.style.top = '0';
        element.style.transform = anchor === 'bottom' ? 'translate(-50%, -100%)' : 'translate(-50%, -50%)';
        const stop = L.marker([point.lat, point.lng], {
          icon: L.divIcon({ className: '', html: element, iconSize: [0, 0], iconAnchor: [0, 0] }),
          keyboard: false,
          zIndexOffset: 500,
          bubblingMouseEvents: false,
        }).on('click', () => this.pointClick.emit(point.id));
        hit.addTo(this.pointLayer!);
        stop.addTo(this.pointLayer!);
        return;
      }
      hit.bindTooltip(point.label ?? '', { direction: 'top' });
      hit.addTo(this.pointLayer!);
    });
  }

  /**
   * The viewer's own position: a blue dot inside a translucent circle of the
   * reported accuracy radius. Drawing the accuracy is the honest part -- a
   * bare dot claims a precision the browser has not offered, and indoors
   * that radius is often hundreds of metres.
   */
  private syncViewer(): void {
    const L = this.leaflet;
    if (!L || !this.viewerLayer) {
      return;
    }
    this.viewerLayer.clearLayers();

    const viewer = this.viewer();
    if (!viewer) {
      return;
    }

    L.circle([viewer.lat, viewer.lng], {
      radius: viewer.accuracy,
      color: CURRENT_BLUE,
      weight: 1,
      opacity: 0.5,
      fillColor: CURRENT_BLUE,
      fillOpacity: 0.12,
      interactive: false,
    }).addTo(this.viewerLayer);

    L.marker([viewer.lat, viewer.lng], {
      icon: L.divIcon({
        className: '',
        html: '<span class="viewer-dot"></span>',
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      }),
      // Below the vehicles: this is context, not the subject of the map.
      zIndexOffset: -500,
      title: 'Your location',
    })
      .bindPopup(`You are here (±${Math.round(viewer.accuracy)} m)`)
      .addTo(this.viewerLayer);
  }

  /**
   * Put the vehicles back in view after the viewer has panned away.
   *
   * Clearing userMovedMap is the point: that flag is what stops automatic
   * refitting once someone takes the camera, and asking for this is asking
   * for automatic framing back.
   */
  recentre(): void {
    this.focusVehicle = false;
    this.userMovedMap = false;
    this.fit();
  }

  /**
   * The focus button: close in on the vehicle, and on a second press (with
   * the camera still where that left it) pull back out to the whole route.
   * Where there is no single vehicle to close in on it is plain recentre.
   */
  toggleFocus(): void {
    const focusedNow = this.focusVehicle && !this.userMovedMap;
    const toVehicle = !focusedNow && !!this.focusTarget();
    this.recentre();
    if (toVehicle) {
      this.focusVehicle = true;
      this.fit();
    }
  }

  /** The vehicle this map is about: the one it follows (a history page),
   * or the only marker there is. None on a fleet view. */
  private focusTarget(): { lat: number; lng: number } | null {
    const markers = this.markers();
    const id = this.followId();
    const marker = id ? markers.find((m) => m.id === id) : markers.length === 1 ? markers[0] : undefined;
    return marker ?? null;
  }

  /**
   * Where the camera is, for the engine being switched to. Zoom is on
   * Leaflet's 256px-tile scale (MapLibre converts), and the framing state
   * travels too -- whether the viewer has taken the camera, and whether
   * focus is on the vehicle -- so the other engine neither lands a zoom
   * level off nor reframes on its own at the next refresh.
   */
  camera(): { lat: number; lng: number; zoom: number; held: boolean; focus: boolean } | null {
    const center = this.map?.getCenter();
    return center && this.map
      ? {
          lat: center.lat,
          lng: center.lng,
          zoom: this.map.getZoom(),
          held: this.userMovedMap,
          focus: this.focusVehicle,
        }
      : null;
  }

  setCamera(camera: { lat: number; lng: number; zoom: number; held: boolean; focus: boolean }): void {
    const map = this.map;
    if (!map) {
      return;
    }
    this.focusVehicle = camera.focus;
    this.programmatic(() => map.setView([camera.lat, camera.lng], camera.zoom, { animate: false }));
    this.userMovedMap = camera.held;
  }

  /** Bring the viewer's own position into view. */
  centreOnViewer(): void {
    const viewer = this.viewer();
    const map = this.map;
    if (!viewer || !map) {
      return;
    }
    this.programmatic(() => map.setView([viewer.lat, viewer.lng], Math.max(map.getZoom(), 14)));
  }

  /** Outlines only frame the fleet; they never move the view themselves. */
  private syncGeofences(): void {
    const L = this.leaflet;
    const layer = this.geofenceLayer;
    if (!L || !layer) {
      return;
    }
    layer.clearLayers();
    const style = { ...GEOFENCE_STYLE, pane: GEOFENCE_PANE };
    for (const fence of this.geofences()) {
      let shape: Layer | undefined;
      if (fence.kind === 'circle' && fence.center && fence.radius_m) {
        shape = L.circle([fence.center.lat, fence.center.lng], { ...style, radius: fence.radius_m });
      } else if (fence.vertices && fence.vertices.length >= 3) {
        shape = L.polygon(
          fence.vertices.map((p) => [p.lat, p.lng] as [number, number]),
          style,
        );
      }
      if (!shape) {
        continue;
      }
      // A text node, not a string: Leaflet treats string content as HTML,
      // and a fence name is whatever its owner typed.
      const label = document.createElement('span');
      label.textContent = fence.name;
      shape.bindTooltip(label, { sticky: true, className: 'geofence-label' }).addTo(layer);
    }
  }

  private syncPin(): void {
    const L = this.leaflet;
    if (!L || !this.pinLayer) {
      return;
    }

    this.dropped?.remove();
    this.dropped = undefined;

    const pin = this.pin();
    if (!pin) {
      return;
    }

    this.dropped = L.marker([pin.lat, pin.lng], {
      icon: L.divIcon({
        className: '',
        html: '<div class="drop-pin"><span class="head"></span></div>',
        iconSize: [22, 30],
        // Anchored at the tip, which is what the pin is pointing at.
        iconAnchor: [11, 30],
        popupAnchor: [0, -28],
      }),
      title: pin.label,
      zIndexOffset: 1000,
    })
      .bindPopup(popupFor({ label: pin.label, lat: pin.lat, lng: pin.lng, details: pin.details }))
      .addTo(this.pinLayer);
  }

  /** Run a view change of our own without it counting as viewer input. */
  private programmatic(change: () => void): void {
    this.movingProgrammatically = true;
    change();
    // Cleared after the animation, since the events arrive during it. One
    // timer, restarted -- follow calls this every animation frame.
    clearTimeout(this.programmaticTimer);
    this.programmaticTimer = setTimeout(() => (this.movingProgrammatically = false), 400);
  }

  /**
   * Keep (lat, lng) centred, called every animation frame while following
   * a replay or a gliding vehicle.
   *
   * panTo would do it, but each call ends in a `moveend`, and on moveend
   * Leaflet redraws the whole route canvas and works out a fresh set of
   * tiles -- sixty times a second, which is what made replay stutter on
   * phones. Instead each frame only slides the map pane (the cheap part,
   * a CSS transform) and fires `move`; the `moveend` that redraws and loads
   * tiles goes out at most every FOLLOW_SETTLE_MS, and once more when the
   * motion stops.
   */
  private followTo(lat: number, lng: number): void {
    const map = this.map;
    // Once the viewer takes the camera (including a two-finger pinch), stop
    // replay-follow pans. Otherwise every animation frame moves the pane
    // while Leaflet is calculating the pinch, making touch zoom feel inert.
    if (!map || this.userMovedMap) {
      return;
    }
    const internals = map as unknown as { _rawPanBy?: (offset: unknown) => void };
    const size = map.getSize();
    const offset = map.latLngToContainerPoint([lat, lng]).subtract(size.divideBy(2)).round();
    if (!internals._rawPanBy || !size.contains(offset)) {
      // A jump (or a Leaflet without the internal): the ordinary way.
      this.programmatic(() => map.panTo([lat, lng], { animate: false }));
      return;
    }
    if (!offset.x && !offset.y) {
      return;
    }
    this.programmatic(() => {
      internals._rawPanBy!(offset);
      map.fire('move');
    });
    const now = performance.now();
    if (now - this.lastFollowSettle >= FOLLOW_SETTLE_MS) {
      this.lastFollowSettle = now;
      map.fire('moveend');
    }
    clearTimeout(this.followSettleTimer);
    this.followSettleTimer = setTimeout(() => {
      this.lastFollowSettle = performance.now();
      this.map?.fire('moveend');
    }, FOLLOW_SETTLE_MS);
  }

  /** What an automatic fit frames: the moving vehicles under focusMoving,
   * while there are any, otherwise every marker. */
  private framed(): readonly MapMarker[] {
    const markers = this.markers();
    if (!this.focusMoving()) {
      return markers;
    }
    const moving = markers.filter((marker) => marker.moving);
    return moving.length ? moving : markers;
  }

  private fit(): void {
    const L = this.leaflet;
    const map = this.map;
    if (!L || !map) {
      return;
    }

    const points: [number, number][] = this.framed().map((m) => [m.lat, m.lng]);
    for (const point of this.track()?.points ?? []) {
      points.push([point[0], point[1]]);
    }
    if (!points.length) {
      return;
    }

    this.hasFitted = true;
    const vehicle = this.focusVehicle ? this.focusTarget() : null;
    this.programmatic(() => {
      if (vehicle) {
        map.setView([vehicle.lat, vehicle.lng], Math.max(this.zoom(), FOCUS_ZOOM));
        return;
      }
      if (points.length === 1) {
        // The one vehicle on the move, out of several: close enough to see
        // the road it is on, not the city-wide default.
        const closeIn = this.focusMoving() && this.markers().length > 1;
        map.setView(points[0], closeIn ? Math.max(this.zoom(), FOCUS_ZOOM - 1) : this.zoom());
        return;
      }
      // Same padding and closest zoom as MapLibre's fit (its 14 on 512px
      // tiles is 15 here), so both engines frame a route alike.
      map.fitBounds(L.latLngBounds(points), { padding: [56, 56], maxZoom: 15 });
    });
  }

  private iconFor(marker: MapMarker, selected: boolean) {
    const L = this.leaflet!;
    const current = marker.kind === 'current';
    const statusColor = current
      ? CURRENT_BLUE
      : (STATUS_COLORS[marker.status] ?? STATUS_COLORS['offline']);
    // Selection and halted both recolour the disc -- selection wins when
    // both are true, since it is the more deliberate, temporary signal.
    const selectedAccent = selectedAccentColor();
    const pinColor = selected ? selectedAccent : marker.halted ? HALTED_AMBER : statusColor;

    const hasCourse = marker.courseDeg !== null && marker.courseDeg !== undefined;
    const course = hasCourse ? Math.round(marker.courseDeg!) : 0;
    // A halted vehicle isn't heading anywhere, and a stale/offline device's
    // course_deg can be hours or days old -- rotating to either presents
    // old or meaningless data as a current fact, so only 'live'/'idle'
    // fleet markers tilt. Always true for a `current`-kind marker
    // (device-detail's pin and its trip-replay dot): `status` there is
    // derived from the *shown* fix's own timestamp, always "stale" next to
    // wall-clock now while replaying history, which would kill rotation
    // through nearly an entire replay -- `halted` above already gates
    // those correctly frame by frame.
    const showHeading =
      hasCourse && !marker.halted && (current || marker.status === 'live' || marker.status === 'idle');

    // Both the caret and the icon turn with the heading -- see the .dir
    // comment above for why the wrapper, not the caret itself, rotates.
    const arrow = showHeading ? `<span class="dir" style="rotate:${course}deg"><i></i></span>` : '';
    // A soft expanding ring behind the vehicle, the same "this one is live"
    // cue map apps use for a moving location dot -- gated on the same
    // condition as the heading caret above, since both mean the same thing:
    // a fresh, moving fix, not a halted or stale one. Purely additive to
    // the "no ring in the resting state" rule above .device-pin's CSS --
    // that rule is about a *permanent* frame around the icon; this one only
    // exists while the vehicle is actually going somewhere.
    const pulse = showHeading || marker.livePulse ? '<span class="pulse"></span>' : '';
    // On top of the disc recolouring above: the badge names the specific
    // reason (parked), the colour alone only says "something's different".
    const haltedBadge = marker.halted
      ? `<span class="halted-badge" title="${escapeAttr(this.language.t('map.halted'))}"><i></i><i></i></span>`
      : '';

    const scale = this.scale();
    // Base box is 65px (the CSS's --marker-scale default of 1); Leaflet
    // positions the marker off these numbers, not the CSS, so they have to
    // scale in step with it by hand.
    const boxSize = 65 * scale;

    return L.divIcon({
      className: '',
      html:
        `<div class="device-pin${current ? ' current' : ''}${selected ? ' selected' : ''}${showHeading ? ' moving' : ''}${scale <= COMPACT_SCALE ? ' compact' : ''}" ` +
        `style="--pin-color:${pinColor};--marker-scale:${scale}">` +
        `${pulse}${arrow}` +
        `<span class="disc">${vehicleSvg(marker.icon ?? DEFAULT_VEHICLE_ICON, course, showHeading)}</span>${haltedBadge}` +
        `</div>`,
      iconSize: [boxSize, boxSize],
      iconAnchor: [boxSize / 2, boxSize / 2],
      popupAnchor: [0, -boxSize * (30 / 65)],
    });
  }
}

/**
 * Popups are built as DOM, not an HTML string: a device id is whatever a
 * tracker sent us, and it should never be able to reach innerHTML.
 */
function popupFor(marker: {
  id?: string;
  kind?: MapMarker['kind'];
  label: string;
  lat: number;
  lng: number;
  details?: readonly (readonly [string, string])[];
}): HTMLElement {
  const root = document.createElement('div');
  root.className = 'pin-popup';

  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = marker.label;
  root.appendChild(title);

  if (marker.details?.length) {
    const list = document.createElement('dl');
    for (const [key, value] of marker.details) {
      const term = document.createElement('dt');
      term.textContent = key;
      const description = document.createElement('dd');
      description.textContent = value;
      list.append(term, description);
    }
    root.appendChild(list);
  }

  // The vehicle page's own vehicle ('current') gets no buttons: that page
  // already is its history, and the card is there to read time and speed
  // off during a replay -- two buttons only covered more of the route.
  if (marker.kind === 'current') {
    return root;
  }
  // History before Share: seeing where it's been is the more common next
  // step than sending this one spot to someone else. Omitted for the
  // dropped pin (no `id` -- it is a coordinate, not a device with history).
  if (marker.id) {
    root.appendChild(historyLink(marker.id));
  }
  root.appendChild(shareButton(marker.lat, marker.lng, marker.label));
  return root;
}

/**
 * A link into device-detail's full history (range picker, replay, chart) --
 * a real `<a href>`, same reasoning as shareButton: this popup is plain DOM
 * outside Angular's router, so there is no routerLink to bind here, and a
 * genuine link navigates reliably regardless.
 */
function historyLink(deviceId: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.href = `/devices/${encodeURIComponent(deviceId)}`;
  link.className = 'popup-share';
  link.textContent = '📖 History';
  return link;
}

/**
 * A share link built into every popup -- plain DOM, not an Angular
 * template, since Leaflet popups render outside the component tree and
 * events posted here never reach Angular's change detection.
 *
 * A real `<a href target="_blank">`, not a `<button>` that calls
 * `window.open()` from script: a scripted popup opened from inside an
 * async handler (after an `await`, or even just one microtask removed from
 * the click) is exactly what browsers' popup blockers exist to stop, and
 * several did -- silently, with no error to catch, which looked like the
 * button "not working" for no visible reason. A genuine link click is
 * never blocked, on any browser.
 *
 * Prefers the device's own OS share sheet (`navigator.share`, what a phone
 * has) so the recipient gets a real message with a real map link, not a
 * raw pair of numbers -- that path intercepts the click and never
 * navigates this tab at all. A desktop browser mostly lacks the Web Share
 * API entirely, so there the link just opens normally.
 */
function shareButton(lat: number, lng: number, label: string): HTMLAnchorElement {
  // Fixed to 6 decimals, same precision as the Position row -- a raw
  // number drops trailing zeros (21.53183, not 21.531830), which is still
  // a valid query but reads as a different, less precise-looking value.
  const url = `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
  const restLabel = '📍 Share location';

  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.className = 'popup-share';
  link.textContent = restLabel;

  const flash = (message: string) => {
    link.textContent = message;
    setTimeout(() => {
      link.textContent = restLabel;
    }, 1500);
  };

  link.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!navigator.share) {
      // Let the browser's own link-click handle opening the tab; just add
      // a clipboard copy alongside it, best-effort and non-blocking.
      navigator.clipboard?.writeText(url).then(
        () => flash('Opened ↗'),
        () => {},
      );
      return;
    }
    // The OS share sheet replaces the click entirely -- it sends the link
    // (and copies nothing), so this tab must not also navigate away.
    //
    // url only, no separate `text` field: the coordinates are already in
    // the link, and macOS/iOS's own share sheet has its own "Copy" action
    // that joins `text` and `url` together with a line break -- passing
    // both meant every plain copy came out as the same coordinates twice.
    event.preventDefault();
    navigator.share({ title: label, url }).catch(() => {
      // The share sheet's own cancel -- not a failure worth reporting.
    });
  });

  return link;
}

/** Escapes a translated string before it goes into an HTML attribute in the
 * marker markup Leaflet renders. The dictionaries are ours, but building
 * markup by concatenation without escaping is the habit worth not forming. */
function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** While following, how often the map is allowed to redraw its vector
 * layers and look for new tiles (see followTo). */
const FOLLOW_SETTLE_MS = 250;

/**
 * Tile layer settings for a camera that moves (replay, follow): ask for new
 * tiles while the map is still moving rather than only once it stops --
 * Leaflet's phone default, which left a following camera driving into blank
 * squares -- and keep a wider ring of tiles around the view.
 */
const MOVING_TILE_OPTIONS = { updateWhenIdle: false, keepBuffer: 4 };

