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
import type {
  GeoJSONSource,
  Map as GlMap,
  Marker as GlMarker,
  Popup as GlPopup,
  StyleSpecification,
} from 'maplibre-gl';
import type { Feature, FeatureCollection } from 'geojson';

import { environment } from '../../../environments/environment';
import { formatDurationMin } from '../../core/format';
import { Language } from '../../core/language.service';
import { MapEngine } from '../../core/map-engine.service';
import { MapSettingsStore } from '../../core/map-settings.service';
import { MapFallback } from '../../core/map-fallback.service';
import { Theme } from '../../core/theme.service';
import { COMPACT_SCALE, effectiveMarkerScale } from './marker-zoom-scale';
import {
  ARROW_MIN_ZOOM,
  ARROW_SPACING_PX,
  GAP_COLOR,
  GAP_WIDTH,
  HISTORY_MARK_RATIO,
  ROUTE_CASING_COLOR,
  ROUTE_CASING_WIDTH,
  ROUTE_WIDTH,
  haltMarkElement,
  historyMarkCanvas,
  parkPinScale,
} from './history-marks';
import { haltLabelFontSize } from './halt-label-size';
import { Geofence } from '../../core/models';
import { ENGINE_CHAIN, TileFallback } from './tile-fallback';
import { geofenceFeatures } from './geofence-shapes';
import { markerCaption } from './marker-caption';
import { MapMarker, MapPin, MapPoint, MapTrack, MapTrail } from './map.types';
import { DEFAULT_VEHICLE_ICON, vehicleSvg } from './vehicle-icons';
import { Loading } from '../ui/loading';
import { widenRoads } from './road-width';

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

/** The red the geofence editor draws with -- see map-leaflet.ts. */
const GEOFENCE_COLOR = '#dc2626';
const PIN_RED = '#ea4335';

/**
 * The selected vehicle's colour.
 *
 * Violet because the four status colours already take green, amber, orange
 * and grey, and current-location takes blue -- a selection drawn in any of
 * those would read as a status.
 */
const SELECTED_VIOLET = '#a855f7';

/**
 * A halted vehicle's disc colour -- same indigo as the corner pause-badge
 * (see .halted-badge below), so the two read as one fact instead of two.
 * Below selection in priority (a selected device still shows violet, its
 * own more deliberate, temporary signal) but above ordinary status: the
 * whole point is that "parked" should be visible without having to spot a
 * small badge first.
 */
const HALTED_INDIGO = '#6366f1';

/**
 * Wall-clock time an `animateMoves` glide takes to cross one update -- long
 * enough to read as travel rather than a blink, short enough that it has
 * settled well before the next poll (environment.refreshMs) lands. A fix
 * arriving sooner than that (the live socket can deliver one at any moment)
 * simply replaces the glide in flight, from wherever it had got to.
 */
const MOVE_DURATION_MS = 1000;

/** How long to wait for the style before re-requesting it, and before
 * giving up on 'load' and setting the map up anyway. */
const STYLE_RETRY_MS = 4000;
const STYLE_GIVE_UP_MS = 10000;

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
 * How long the camera takes to settle onto a new bearing.
 *
 * Slower than MOVE_DURATION_MS on purpose: the vehicle should arrive at its
 * new position before the world has finished turning under it, which is what
 * makes a turn read as the map swinging round a moving vehicle rather than
 * the vehicle being dragged sideways across a static one.
 */
const BEARING_EASE_MS = 1400;

/**
 * Heading changes below this are not turns, they are GPS noise.
 *
 * A stationary tracker still reports a course, and it wanders by a few
 * degrees between fixes. Rotating the entire map for that would leave it
 * permanently, slightly, drifting -- the single most nauseating thing a
 * rotating map can do. Only a change bigger than this moves the camera.
 */
const BEARING_DEADZONE_DEG = 8;

/**
 * Vector basemaps, from OpenFreeMap -- genuinely key-less, and vector rather
 * than raster for one specific reason: rotation.
 *
 * A raster basemap has its street names baked into the image, so turning the
 * map turns the text with it and half the labels end up upside-down. Vector
 * tiles re-lay their labels at every bearing, which is exactly why every
 * navigation app that rotates is vector-rendered. Rotation is the feature
 * these screens exist for, so raster was not an option here.
 *
 * The same warning the Esri/CARTO note carried still applies and is why
 * these were checked by fetching a real tile rather than trusting a 200: an
 * endpoint can answer perfectly and still hand back something unusable.
 * These return live OpenMapTiles vector data over the fleet's own region.
 */
const OFM = 'https://tiles.openfreemap.org/styles';

const BASEMAPS: {
  name: string;
  style: string;
  theme?: 'dark' | 'light';
}[] = [
  // The light-theme default -- real place/road labels, reads like Google
  // Maps -- matching the raster build's own default (see map-leaflet.ts's
  // Streets entry). Light (positron) stays selectable for the plainer,
  // data-overlay look, same role its Leaflet counterpart plays.
  { name: 'Streets', style: `${OFM}/liberty`, theme: 'light' },
  { name: 'Dark', style: `${OFM}/dark`, theme: 'dark' },
  { name: 'Light', style: `${OFM}/positron` },
];

/**
 * A custom style from the environment wins outright when one is configured,
 * the same precedence the raster build gave `environment.mapTile`. Note this
 * must now be a MapLibre *style* URL, not an {x}/{y}/{z} tile template --
 * a raster template here would load but would not rotate correctly, which
 * is the whole point of this map.
 */
const AVAILABLE_BASEMAPS = environment.mapTile.url
  ? [{ name: environment.mapTile.name || 'Custom', style: environment.mapTile.url }, ...BASEMAPS]
  : BASEMAPS;

/**
 * Ola Maps' vector styles, offered only while an admin has saved an Ola key
 * (Settings > Map). The key is not in these URLs: olaRequest adds it to every
 * request that goes to Ola, the style itself and its tiles, sprites and fonts.
 */
const OLA = 'https://api.olamaps.io/tiles/vector/v1/styles';
const OLA_HOST = 'api.olamaps.io';
const OLA_BASEMAPS = [
  { name: 'Ola Streets', style: `${OLA}/default-light-standard/style.json`, theme: 'light' as const },
  { name: 'Ola Dark', style: `${OLA}/default-dark-standard/style.json`, theme: 'dark' as const },
];
const OLA_ATTRIBUTION = '© Ola Maps © OpenStreetMap contributors';

/** Ola's address with the key added; any other address untouched. */
export function olaRequest(url: string, key: string | null): { url: string } {
  if (!key || !isOlaUrl(url) || /[?&]api_key=/.test(url)) {
    return { url };
  }
  return { url: `${url}${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(key)}` };
}

function isOlaUrl(url: string): boolean {
  try {
    return new URL(url).hostname === OLA_HOST;
  } catch {
    return false;
  }
}

/** Ola's style carries no credit line of its own; its licence asks for one. */
function creditOla(style: StyleSpecification): StyleSpecification {
  const sources = style.sources ?? {};
  const isOla = Object.values(sources).some((source) => {
    const s = source as { url?: string; tiles?: string[] };
    return (s.url && isOlaUrl(s.url)) || s.tiles?.some(isOlaUrl);
  });
  if (!isOla) {
    return style;
  }
  const credited: StyleSpecification['sources'] = {};
  let first = true;
  for (const [id, source] of Object.entries(sources)) {
    credited[id] =
      first && 'type' in source && (source.type === 'vector' || source.type === 'raster')
        ? { ...source, attribution: OLA_ATTRIBUTION }
        : source;
    if (credited[id] !== source) {
      first = false;
    }
  }
  return { ...style, sources: credited };
}

/**
 * The basemap switcher the raster build had via `L.control.layers` --
 * MapLibre has no built-in equivalent, so this reimplements the same idea as
 * a native dropdown matching Leaflet's layer control. Picking one is a real
 * user choice, not a theme side-effect, hence the separate `onPick` callback
 * rather than folding this into `applyThemeBasemap`.
 */
class BasemapSwitcherControl {
  private container?: HTMLDivElement;
  private buttons = new Map<string, HTMLButtonElement>();

  constructor(
    private readonly names: readonly string[],
    private readonly onPick: (name: string) => void,
  ) {}

  onAdd(): HTMLElement {
    const container = document.createElement('div');
    container.className = 'maplibregl-ctrl leaflet-control-layers basemap-switcher';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'leaflet-control-layers-toggle';
    toggle.setAttribute('aria-label', 'Map styles');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" /></svg>';
    const options = document.createElement('div');
    options.className = 'basemap-options';
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', 'Map styles');
    for (const name of this.names) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'basemap-option';
      button.textContent = name;
      button.addEventListener('click', () => this.onPick(name));
      options.appendChild(button);
      this.buttons.set(name, button);
    }
    toggle.addEventListener('click', () => {
      const expanded = container.classList.toggle('leaflet-control-layers-expanded');
      toggle.setAttribute('aria-expanded', String(expanded));
    });
    container.append(toggle, options);
    this.container = container;
    return container;
  }

  onRemove(): void {
    this.container?.remove();
    this.container = undefined;
    this.buttons.clear();
  }

  setActive(name: string): void {
    for (const [buttonName, button] of this.buttons) {
      const active = buttonName === name;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }
}

/** How close the focus button brings the camera to a single vehicle --
 * street level, where the road it is on is readable. (Leaflet raster
 * scale; MapLibre uses one less for the same view.) */
const FOCUS_ZOOM = 16;

@Component({
  selector: 'app-map-maplibre',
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

    /* Marker styles are global-ish by necessity: MapLibre appends marker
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
       (pinHtml below), so a halted or stale vehicle never gets one. */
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
    /* No position here: MapLibre's .maplibregl-marker is position:absolute
       and places the pin with a transform. A component rule setting
       position:relative outranked it, so every pin sat in the page flow,
       pushed down by the pins before it, and slid off its spot on zoom. */
    :host ::ng-deep .drop-pin {
      width: 22px;
      height: 30px;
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

    /* Google-style teardrop pin for stops and trip ends: coloured head, white
       rim and centre dot, tip on the spot (bottom of the box). */
    :host ::ng-deep .stop-pin {
      width: 22px;
      height: 28px;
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
       in the same indigo as the pause badge on the disc so the two read as
       one fact rather than two separate indicators. Transparent and small:
       the badge on the disc already carries the "halted" signal, so this
       is a quiet caption, not a second badge competing with the map. */
    :host ::ng-deep .halt-label {
      background: transparent;
      border: 0;
      box-shadow: none;
      color: #4338ca;
      font-size: 0.6875rem;
      font-weight: 700;
      padding: 0;
      white-space: nowrap;
      pointer-events: none;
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

    /* MapLibre gives every marker a transform of its own; the label is
       positioned by its offset, so nothing here should fight that. */
    /* The speed tag by a moving vehicle (live map): the same quiet caption, in the accent colour. */
    :host ::ng-deep .halt-label.speed-label {
      color: #0369a1;
    }

    :host ::ng-deep .maplibregl-marker.halt-label {
      pointer-events: none;
    }
  `,
})
export class MapMaplibre implements AfterViewInit, OnDestroy {
  readonly markers = input<readonly MapMarker[]>([]);
  readonly track = input<MapTrack | null>(null);
  /** Thin per-vehicle lines drawn behind everything (the live map). */
  readonly trails = input<readonly MapTrail[]>([]);
  /** Google-style green start / red end pins at the trail's two ends. */
  readonly tripEnds = input(false);
  /** Historical fixes drawn as small dots along the trail, clickable. */
  readonly points = input<readonly MapPoint[]>([]);
  /** The dropped pin. Setting it pans the map to that spot. */
  readonly pin = input<MapPin | null>(null);
  /** The viewer's own position, drawn as the standard blue dot. */
  readonly viewer = input<{ lat: number; lng: number; accuracy: number } | null>(null);
  /** Marker to highlight and, when `follow` is set and `followId` is not
   * given, keep centred. */
  readonly selectedId = input<string | null>(null);
  /** Follow this marker specifically, regardless of which one is selected --
   * what a trip replay needs to stay centred on its own device. */
  readonly followId = input<string | null>(null);
  readonly follow = input(false);
  /** Glide markers between fixes instead of letting them jump. */
  readonly animateMoves = input(false);
  /**
   * Turn the whole map so the followed vehicle's heading points up the
   * screen -- the orientation every navigation app uses, where "ahead" is
   * always the top edge and a left turn visibly swings the world right.
   *
   * Only meaningful with `follow`, since there is otherwise no vehicle whose
   * heading to adopt. Off by default: a fleet overview is read as a map, and
   * a map that is not north-up is harder to read, so this is for the screens
   * that are actually following one vehicle.
   */
  readonly rotateToHeading = input(false);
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
  /** Multiplies every marker's size (65px box at 1). */
  readonly markerScale = input(1);
  /** On Leaflet's scale -- see the zoomend handler. */
  private readonly zoomLevel = signal(16);
  /** Vehicle marker size: the page's own scale times the zoom's, floored. */
  private readonly scale = computed(() =>
    effectiveMarkerScale(this.markerScale(), this.zoomLevel()),
  );
  /** Geofence boundaries, drawn beneath trails and vehicles. */
  readonly geofences = input<readonly Geofence[]>([]);

  readonly markerClick = output<string>();
  readonly pointClick = output<number>();
  /** The zoom level (on Leaflet's scale) whenever it changes, and once at the start. */
  readonly zoomChange = output<number>();

  private readonly canvas = viewChild.required<ElementRef<HTMLDivElement>>('canvas');
  private readonly theme = inject(Theme);
  private readonly language = inject(Language);
  private readonly engineService = inject(MapEngine);
  private readonly mapSettings = inject(MapSettingsStore);
  private readonly mapFallback = inject(MapFallback);
  /** OpenFreeMap's vector tiles, then Leaflet's raster ones (see tile-fallback.ts). */
  private readonly sourceFallback = new TileFallback(ENGINE_CHAIN);
  protected readonly ready = signal(false);

  private gl?: typeof import('maplibre-gl');
  private map?: GlMap;

  /** Vehicle pins, by marker id. HTML markers, so they survive a style swap. */
  private readonly pins = new Map<string, GlMarker>();
  /** What each pin's HTML was built from, so it is only rebuilt when the
   * appearance actually changes. Heading is deliberately not part of this:
   * turning is a `setRotation` call now, not a DOM rebuild. */
  private readonly iconKeys = new Map<string, string>();
  /**
   * Whether the current style is usable for adding sources and layers.
   *
   * Not map.isStyleLoaded(): inside the 'style.load' handler that still
   * reports false while the new style's own sources finish loading, so every
   * sync below bailed out and a theme change silently dropped the trail.
   * setStyle clears this; 'style.load' sets it again.
   */
  private styleReady = false;
  /** Bound once; see bindPointHandlers. */
  private pointHandlersBound = false;
  private pointPopup?: GlPopup;
  /** Bound once; see bindGeofenceHandlers. */
  private geofenceHandlersBound = false;
  /** Halted-duration captions, one per parked vehicle, keyed by marker id. */
  private readonly haltLabels = new Map<string, GlMarker>();
  /** In-flight glide animations, by marker id. */
  private readonly moveFrames = new Map<string, number>();
  /** Everything drawn for the current trail: arrows, endpoints, halt labels. */
  /**
   * Overlay markers, kept in two sets because two independent effects own
   * them. Pooling them would mean a trail refresh silently deleting the halt
   * labels the points effect had drawn, with nothing left to put them back
   * until the points themselves happened to change.
   */
  private trailOverlays: GlMarker[] = [];
  private pointOverlays: GlMarker[] = [];
  private viewerMarker?: GlMarker;
  private dropped?: GlMarker;
  private resizeFitFrame?: number;

  private hasFitted = false;
  /**
   * Whether framing centres on the one vehicle this map is about (close
   * enough to see which street it is on) rather than on everything drawn.
   * Off to begin with, so a history page opens on the whole route; the
   * focus button flips it, see toggleFocus.
   */
  private focusVehicle = false;
  private readonly cleanups: (() => void)[] = [];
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
  /** OpenFreeMap or Ola, as the map was last built for (see applyProvider). */
  private lastProvider: 'ofm' | 'ola' = 'ofm';
  /** The switcher's current list, to tell when it needs rebuilding. */
  private switcherNames = '';
  private basemapControl?: BasemapSwitcherControl;

  private userMovedMap = false;
  private movingProgrammatically = false;
  /** Last bearing the camera was sent to, so the dead-zone below can tell a
   * real turn from GPS jitter. */
  private lastBearing: number | null = null;

  private readonly fitKey = computed(() => {
    const markers = this.framed()
      .map((m) => `${m.id}:${m.lat.toFixed(5)},${m.lng.toFixed(5)}`)
      .join('|');
    const track = this.track()?.points.length ?? 0;
    return `${markers}#${track}`;
  });

  constructor() {

    effect(() => {
      this.markers();
      this.selectedId();
      this.scale();
      if (this.ready()) {
        this.syncMarkers();
      }
    });

    // Following a vehicle starts by closing in on it. Play on a day-long
    // route used to keep the whole route in frame, with the vehicle a dot
    // crawling across it; pressing play is asking to watch the vehicle.
    // Only where there is one vehicle the map is about (focusTarget) -- on
    // the fleet map, follow keeps whatever zoom the viewer chose.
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
      this.fitKey();
      if (!this.ready()) {
        return;
      }
      // Never wrestle the viewer for the viewport: once they have zoomed or
      // panned, the only automatic fit left is the very first one.
      if (!this.hasFitted || (this.autoFit() && !this.follow() && !this.userMovedMap)) {
        this.fit();
      }
    });

    effect(() => {
      if (!this.active() || !this.ready()) {
        return;
      }
      this.map?.resize();
      if ((this.autoFit() || !this.hasFitted) && !this.follow() && !this.userMovedMap) {
        this.fit();
        requestAnimationFrame(() => {
          if (this.active() && !this.follow() && !this.userMovedMap) {
            this.map?.resize();
            this.fit();
          }
        });
      }
    });

    // Following, and -- when rotateToHeading is on -- turning the world so
    // the vehicle's heading points up.
    effect(() => {
      const id = this.followId() ?? this.selectedId();
      // Reading markers() *tracked* is what makes follow track a moving
      // vehicle rather than recentring once when it is selected: a replay
      // rewrites this signal continuously and the camera should go with it.
      //
      // Under animateMoves the glide carries the camera itself frame by
      // frame (see animateMarkerTo), so reading tracked here would fight it
      // by jumping to the un-glided endpoint a whole second ahead of the
      // vehicle. Untracked still re-runs this on a follow/selection change,
      // which has to recentre immediately.
      const markers = this.animateMoves() ? untracked(this.markers) : this.markers();
      const rotate = this.rotateToHeading();
      if (!this.ready() || !this.follow() || !id) {
        return;
      }
      const marker = markers.find((m) => m.id === id);
      if (!marker) {
        return;
      }
      if (rotate) {
        this.faceHeading(marker);
      }
      if (!this.animateMoves()) {
        this.programmatic(() =>
          this.map?.jumpTo({ center: [marker.lng, marker.lat] }),
        );
      }
    });

    // Turning rotation off should put the map back the way it was found,
    // rather than leaving it stuck at whatever heading it last held.
    effect(() => {
      const rotate = this.rotateToHeading();
      if (this.ready() && !rotate) {
        this.lastBearing = null;
        untracked(() => this.programmatic(() => this.map?.easeTo({ bearing: 0, duration: 500 })));
      }
    });

    effect(() => {
      this.track();
      this.theme.resolved();
      if (this.ready()) {
        this.syncTrack();
      }
    });

    effect(() => {
      this.trails();
      if (this.ready()) {
        this.syncTrails();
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
      this.engineService.vectorProvider();
      this.mapSettings.olaKey();
      if (this.ready()) {
        untracked(() => this.applyProvider());
      }
    });

    effect(() => {
      this.viewer();
      if (this.ready()) {
        this.syncViewer();
      }
    });

    effect(() => {
      this.geofences();
      if (this.ready()) {
        this.syncGeofences();
      }
    });

    effect(() => {
      this.pin();
      if (this.ready()) {
        this.syncPin();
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
   * and leaves the map silently stuck on "Loading map…".
   */
  ngAfterViewInit(): void {
    this.init().catch((error: unknown) => console.error('[map] init failed:', error));
  }

  ngOnDestroy(): void {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    for (const frame of this.moveFrames.values()) {
      cancelAnimationFrame(frame);
    }
    this.moveFrames.clear();
    if (this.resizeFitFrame !== undefined) {
      cancelAnimationFrame(this.resizeFitFrame);
    }
    this.map?.remove();
    this.map = undefined;
    this.pins.clear();
    this.iconKeys.clear();
    this.haltLabels.clear();
  }

  /**
   * A vector tile or the style loaded or failed. Past the failure rule the map hands over to Leaflet
   * (its raster providers are separate hosts), for 30 minutes and without touching the saved choice.
   */
  private reportSource(event: 'ok' | 'fail' | 'fatal' | null): void {
    if (!event || !this.active() || (event !== 'ok' && navigator.onLine === false)) {
      return;
    }
    if (this.sourceFallback.report(event, Date.now()) === 'leaflet') {
      console.warn('[map] vector tiles are not loading (likely blocked) -- switching to Leaflet.');
      this.engineService.fallbackTo('leaflet');
      this.mapFallback.announce('Leaflet');
    }
  }

  private async init(): Promise<void> {
    const gl = await import('maplibre-gl');
    this.gl = gl;

    // The Ola key decides whether Ola Maps is on offer; wait for it briefly,
    // never long enough to hold up a map that does not need it.
    await Promise.race([this.mapSettings.load(), new Promise((resolve) => setTimeout(resolve, 2000))]);
    this.lastProvider = this.engineService.vectorProvider();
    const base = this.basemapForTheme();
    const style = this.basemaps().find((b) => b.name === base) ?? this.basemaps()[0];
    this.currentBase = style.name;

    const map = new gl.Map({
      container: this.canvas().nativeElement,
      style: style.style as string | StyleSpecification,
      center: [77.59, 12.97],
      zoom: this.zoom(),
      // The map can be turned (right-drag or two fingers); the compass in
      // NavigationControl below is the way back to north.
      attributionControl: { compact: true },
      // Ola needs its key on every request (style, tiles, sprites, fonts).
      transformRequest: (url) => olaRequest(url, this.mapSettings.olaKey()),
      transformStyle: (_previous, next) => creditOla(next),
    });
    this.map = map;

    // MapLibre fails a bad style, source or worker load by emitting this
    // event rather than throwing -- silently, if nothing is listening. Left
    // unheard, the map component sits on "Loading map…" forever with no clue
    // why, which is exactly what happened here once before this existed.
    map.on('error', (e) => {
      console.error('[map] failed to load:', e.error?.message ?? e);
      // A tile or source that would not load counts toward the fallback rule; the style itself (or
      // anything else before the style is ready) failing is fatal at once -- see tile-fallback.ts.
      const detail = e as unknown as { sourceId?: string; tile?: unknown };
      this.reportSource(detail.sourceId || detail.tile ? 'fail' : this.styleReady ? null : 'fatal');
    });
    // A vector tile that arrived: the source is alive.
    map.on('data', (e) => {
      if ((e as unknown as { tile?: unknown }).tile) {
        this.reportSource('ok');
      }
    });

    map.addControl(
      new gl.NavigationControl({ visualizePitch: false, showZoom: true, showCompass: true }),
      'top-left',
    );
    map.addControl(new gl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    this.basemapControl = new BasemapSwitcherControl(
      this.basemaps().map((b) => b.name),
      (name) => this.pickBasemap(name),
    );
    map.addControl(this.basemapControl, 'top-right');
    this.switcherNames = this.basemaps().map((b) => b.name).join('|');
    map.addControl(new gl.FullscreenControl(), 'top-right');
    this.basemapControl.setActive(this.currentBase);

    const zoomIn = map.getContainer().querySelector('.maplibregl-ctrl-zoom-in');
    const zoomOut = map.getContainer().querySelector('.maplibregl-ctrl-zoom-out');
    const fullscreen = map.getContainer().querySelector('.maplibregl-ctrl-fullscreen');
    if (zoomIn) {
      zoomIn.innerHTML = '+';
    }
    if (zoomOut) {
      zoomOut.innerHTML = '−';
    }
    if (fullscreen) {
      fullscreen.innerHTML = '⛶';
    }

    const markManualZoom = () => {
      this.userMovedMap = true;
    };
    zoomIn?.addEventListener('pointerdown', markManualZoom);
    zoomOut?.addEventListener('pointerdown', markManualZoom);

    // Any view change the viewer makes themselves stops the automatic
    // refitting -- same rule the raster build had, and the reason `fit`
    // checks userMovedMap.
    const onMove = () => {
      if (!this.movingProgrammatically) {
        this.userMovedMap = true;
      }
    };
    const onZoomStart = (event: { originalEvent?: unknown }) => {
      // A zoom is deliberate camera input even while replay follow is
      // animating the vehicle; let the viewer keep that zoom level. Only a
      // zoom with a real input event behind it, though: fitBounds/easeTo
      // fire zoomstart too, and counting those meant the map's own first fit
      // switched auto-fit off -- the history, arriving after it, was never
      // framed, and the map sat zoomed in on the lone vehicle marker.
      if (event.originalEvent) {
        this.userMovedMap = true;
      }
    };
    const updateHaltLabelSizes = () => {
      for (const marker of this.haltLabels.values()) {
        const element = marker.getElement();
        element.style.fontSize = `${haltLabelFontSize(map.getZoom(), element.textContent?.length ?? 0)}rem`;
      }
      for (const overlay of this.pointOverlays) {
        const element = overlay.getElement();
        if (element && element.classList.contains('halt-label')) {
          element.style.fontSize = `${haltLabelFontSize(map.getZoom(), element.textContent?.length ?? 0)}rem`;
        }
      }
    };
    map.on('dragstart', onMove);
    map.on('zoomstart', onZoomStart);
    map.on('wheel', markManualZoom);
    map.on('zoom', updateHaltLabelSizes);
    map.on('zoom', () =>
      map.getContainer().style.setProperty('--park-pin-scale', String(parkPinScale(map.getZoom()))),
    );
    // Vehicles shrink as the view widens, same rule as the Leaflet engine.
    // MapLibre's zoom runs one below Leaflet's for the same view (512px vs
    // 256px tiles), hence the +1.
    const updateZoomLevel = () => {
      this.zoomLevel.set(map.getZoom() + 1);
      this.zoomChange.emit(map.getZoom() + 1);
    };
    map.on('zoomend', updateZoomLevel);
    updateZoomLevel();
    map.on('rotatestart', onMove);
    this.cleanups.push(() => {
      map.off('dragstart', onMove);
      map.off('zoomstart', onZoomStart);
      map.off('wheel', markManualZoom);
      map.off('zoom', updateHaltLabelSizes);
      map.off('zoomend', updateZoomLevel);
      map.off('rotatestart', onMove);
      zoomIn?.removeEventListener('pointerdown', markManualZoom);
      zoomOut?.removeEventListener('pointerdown', markManualZoom);
    });

    // A style swap (theme change) drops every source and layer the style did
    // not declare, so the trail has to be rebuilt each time one lands. HTML
    // markers are DOM overlays and survive untouched.
    const onStyle = () => {
      widenRoads(map);
      this.styleReady = true;
      if (!this.ready()) {
        return;
      }
      this.syncGeofences();
      this.syncTrack();
      this.syncPoints();
      this.syncViewer();
    };
    map.on('style.load', onStyle);
    this.cleanups.push(() => map.off('style.load', onStyle));

    // Same re-measure the raster build needs: the container can settle after
    // the map was created, and a stale size misplaces every tile.
    // Only re-measure here. Refitting from this callback feeds back: resize()
    // perturbs layout, the observer fires again, and fit() runs continuously
    // with the camera creeping a fraction each time, so it never settles.
    // Re-framing belongs to the `active` effect, which fires once per switch.
    const observer = new ResizeObserver(() => {
      map.resize();
      if (
        !this.active() ||
        this.follow() ||
        this.userMovedMap ||
        (!this.autoFit() && this.hasFitted)
      ) {
        return;
      }
      if (this.resizeFitFrame !== undefined) {
        cancelAnimationFrame(this.resizeFitFrame);
      }
      this.resizeFitFrame = requestAnimationFrame(() => {
        this.resizeFitFrame = undefined;
        if (
          this.active() &&
          (this.autoFit() || !this.hasFitted) &&
          !this.follow() &&
          !this.userMovedMap
        ) {
          this.fit();
        }
      });
    });
    observer.observe(this.canvas().nativeElement);
    this.cleanups.push(() => observer.disconnect());

    // A style fetch that fails never fires 'load', and switching engines
    // aborts whatever was in flight -- which used to strand this on
    // "Loading map…" for good, with no markers and no fit. Retry the style
    // once, then carry on either way so a second switch is not needed to
    // get a working map back.
    await new Promise<void>((resolve) => {
      if (map.loaded()) {
        resolve();
        return;
      }

      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      map.once('load', done);
      const retry = setTimeout(() => {
        if (!settled) {
          this.styleReady = false;
          map.setStyle(style.style as string | StyleSpecification);
        }
      }, STYLE_RETRY_MS);
      const giveUp = setTimeout(done, STYLE_GIVE_UP_MS);

      this.cleanups.push(() => {
        clearTimeout(retry);
        clearTimeout(giveUp);
        settled = true;
      });
    });

    // Belt and braces for the very first style, whose 'style.load' can fire
    // before the handler above is registered when the style is cached.
    widenRoads(map);
    this.styleReady = true;
    this.ready.set(true);
    this.syncMarkers();
    this.syncTrack();
    this.syncPoints();
    this.syncViewer();
    this.syncPin();
    this.fit();
  }

  /**
   * Turn the camera so `marker`'s heading points up the screen.
   *
   * Two things keep this from becoming motion sickness. A vehicle with no
   * usable heading -- parked, or stale -- never turns the map, because its
   * reported course is either meaningless or hours old. And a change smaller
   * than the dead zone is treated as the GPS jitter it almost always is,
   * rather than a turn worth swinging the whole world for.
   */
  private faceHeading(marker: MapMarker): void {
    const map = this.map;
    const course = marker.courseDeg;
    if (!map || course === null || course === undefined || marker.halted) {
      return;
    }
    if (this.lastBearing !== null) {
      // Compare the short way round the circle, so 359 -> 2 reads as 3
      // degrees rather than 357 and does not trigger a full spin.
      const delta = Math.abs(((course - this.lastBearing + 540) % 360) - 180);
      if (delta < BEARING_DEADZONE_DEG) {
        return;
      }
    }
    this.lastBearing = course;
    this.programmatic(() =>
      map.easeTo({
        bearing: course,
        center: [marker.lng, marker.lat],
        duration: BEARING_EASE_MS,
        // Leave zoom and pitch to the viewer: this is about which way is
        // forward, not about taking over their whole camera.
      }),
    );
  }

  /**
   * Picked by the basemap under the trail, not by the app theme: the map
   * opens on light Streets in dark mode too, and there the dark theme's
   * pale cyan all but vanished. The pale set is for dark imagery only.
   */
  private trailColors() {
    return ['Dark', 'Ola Dark'].includes(this.baseName()) ? TRAIL.dark : TRAIL.light;
  }

  private basemapForTheme(): string {
    const names = this.basemaps().map((b) => b.name);
    if (this.userPickedBase && names.includes(this.currentBase)) {
      return this.currentBase;
    }
    if (this.engineService.vectorProvider() === 'ola') {
      return 'Ola Streets';
    }
    // A configured style wins, as in the raster build; otherwise Streets in
    // either theme, by request -- Dark stays one tap away in the switcher.
    return environment.mapTile.url ? AVAILABLE_BASEMAPS[0].name : 'Streets';
  }

  /** The built-in styles, plus Ola's while an admin has saved an Ola key. */
  private basemaps(): { name: string; style: string; theme?: 'dark' | 'light' }[] {
    return this.mapSettings.olaKey() ? [...AVAILABLE_BASEMAPS, ...OLA_BASEMAPS] : AVAILABLE_BASEMAPS;
  }

  /**
   * Settings > Map changed between MapLibre and Ola Maps, or the Ola key came
   * or went: rebuild the switcher's list and move to the style that now fits.
   */
  private applyProvider(): void {
    const map = this.map;
    if (!map) {
      return;
    }
    const provider = this.engineService.vectorProvider();
    if (provider !== this.lastProvider) {
      this.lastProvider = provider;
      this.userPickedBase = false;
    }
    const names = this.basemaps().map((b) => b.name);
    if (names.join('|') !== this.switcherNames && this.basemapControl) {
      map.removeControl(this.basemapControl);
      this.basemapControl = new BasemapSwitcherControl(names, (name) => this.pickBasemap(name));
      map.addControl(this.basemapControl, 'top-right');
      this.basemapControl.setActive(this.currentBase);
      this.switcherNames = names.join('|');
    }
    this.applyThemeBasemap();
  }

  private applyThemeBasemap(): void {
    const want = this.basemapForTheme();
    const map = this.map;
    if (!map || want === this.currentBase) {
      return;
    }
    const basemap = this.basemaps().find((b) => b.name === want);
    if (!basemap) {
      return;
    }
    this.currentBase = want;
    this.basemapControl?.setActive(want);
    // 'style.load' above rebuilds the trail once this lands.
    this.styleReady = false;
    map.setStyle(basemap.style as string | StyleSpecification);
  }

  /** A viewer picking a basemap by hand from the switcher, not a theme change. */
  private pickBasemap(name: string): void {
    this.userPickedBase = true;
    this.basemapControl?.setActive(name);
    const map = this.map;
    const basemap = this.basemaps().find((b) => b.name === name);
    if (!map || !basemap || name === this.currentBase) {
      return;
    }
    this.currentBase = name;
    map.setStyle(basemap.style as string | StyleSpecification);
  }

  private syncMarkers(): void {
    const gl = this.gl;
    const map = this.map;
    if (!gl || !map) {
      return;
    }

    const selectedId = this.selectedId();
    const scale = this.scale();
    const seen = new Set<string>();

    for (const marker of this.markers()) {
      seen.add(marker.id);
      const isSelected = marker.id === selectedId;
      // Heading is applied with setRotation, not baked into the HTML, so it
      // is deliberately absent here: a turning vehicle should not rebuild
      // its DOM on every fix.
      const iconKey = [
        marker.icon ?? DEFAULT_VEHICLE_ICON,
        marker.status,
        marker.kind ?? 'device',
        marker.halted ? 'halted' : '',
        isSelected ? 'sel' : '',
        scale,
        this.headingShown(marker) ? 'dir' : '',
        marker.livePulse ? 'pulse' : '',
      ].join('|');

      const existing = this.pins.get(marker.id);
      if (existing) {
        const currentPosition = existing.getLngLat();
        const positionChanged =
          currentPosition.lat !== marker.lat || currentPosition.lng !== marker.lng;
        if (positionChanged) {
          if (this.animateMoves()) {
            this.animateMarkerTo(existing, marker.id, marker.lat, marker.lng);
          } else {
            existing.setLngLat([marker.lng, marker.lat]);
          }
        }
        if (this.iconKeys.get(marker.id) !== iconKey) {
          existing.getElement().innerHTML = this.pinHtml(marker, isSelected);
          this.iconKeys.set(marker.id, iconKey);
        }
        existing.setRotation(this.screenRotation(marker));
        // Popup DOM is only visible while open. Rebuilding it on every GPS
        // sync creates needless DOM work for every vehicle in the fleet.
        const popup = existing.getPopup();
        if (popup?.isOpen()) {
          popup.setDOMContent(popupFor(marker));
        }
        this.syncHaltedLabel(marker);
        continue;
      }

      const element = document.createElement('div');
      element.innerHTML = this.pinHtml(marker, isSelected);
      element.style.cursor = 'pointer';
      // A gliding marker (animateMarkerTo) moves out from under the pointer
      // between press and release, so a plain 'click' -- which needs the
      // same element under the cursor at both -- routinely misses a moving
      // vehicle. Pointer capture pins all of this pointer's events, click
      // included, to this element regardless of where it slides to.
      element.addEventListener('pointerdown', (event) => {
        element.setPointerCapture(event.pointerId);
      });
      const pin = new gl.Marker({
        element,
        // Map-aligned, so the glyph turns with the world. Combined with the
        // camera bearing this is what makes the vehicle sit still, pointing
        // up the screen, while the map swings underneath it.
        rotationAlignment: 'map',
        pitchAlignment: 'map',
      })
        .setLngLat([marker.lng, marker.lat])
        .setRotation(this.screenRotation(marker))
        .setPopup(new gl.Popup({ offset: 24, closeButton: true }).setDOMContent(popupFor(marker)))
        .addTo(map);

      // Opening the popup by hand, after the marker exists. MapLibre toggles
      // a marker's popup from a *map-level* click handler that checks
      // whether the target sits inside the marker element -- so the
      // stopPropagation below, which keeps the click from reaching anything
      // else, also stopped the popup ever opening.
      element.addEventListener('click', (event) => {
        event.stopPropagation();
        this.markerClick.emit(marker.id);
        pin.togglePopup();
      });

      this.pins.set(marker.id, pin);
      this.iconKeys.set(marker.id, iconKey);
      this.syncHaltedLabel(marker);
    }

    for (const [id, pin] of this.pins) {
      if (!seen.has(id)) {
        pin.remove();
        this.pins.delete(id);
        this.iconKeys.delete(id);
        this.haltLabels.get(id)?.remove();
        this.haltLabels.delete(id);
        this.stopAnimating(id);
      }
    }
  }

  /**
   * A permanent caption under a halted vehicle showing how long it has been
   * parked -- the pause badge on the disc says *that* it is halted, not for
   * how long, and finding that out otherwise meant opening every popup.
   *
   * Its own marker rather than part of pinHtml: the duration ticks up every
   * poll, and the pin is rebuilt only when `iconKey` changes, so folding the
   * two together would either blink the vehicle or freeze the number.
   */
  private syncHaltedLabel(marker: MapMarker): void {
    const gl = this.gl;
    const map = this.map;
    if (!gl || !map) {
      return;
    }

    // The halted duration, or -- on the live map -- the speed of a moving vehicle.
    const caption = markerCaption(marker, (minutes) =>
      this.language.t('map.haltedFor', { duration: formatDurationMin(minutes) }),
    );
    const existing = this.haltLabels.get(marker.id);
    if (!caption) {
      existing?.remove();
      this.haltLabels.delete(marker.id);
      return;
    }

    const text = caption.text;
    const zoom = map.getZoom();
    const fontSize = `${haltLabelFontSize(zoom, text.length)}rem`;
    if (existing) {
      const position = existing.getLngLat();
      if (position.lat !== marker.lat || position.lng !== marker.lng) {
        existing.setLngLat([marker.lng, marker.lat]);
      }
      const element = existing.getElement();
      if (element.textContent !== text) {
        element.textContent = text;
      }
      if (element.style.fontSize !== fontSize) {
        element.style.fontSize = fontSize;
      }
      const isSpeedLabel = element.classList.contains('speed-label');
      if (isSpeedLabel !== (caption.kind === 'speed')) {
        element.classList.toggle('speed-label', caption.kind === 'speed');
      }
      return;
    }

    const element = document.createElement('span');
    element.className = caption.kind === 'speed' ? 'halt-label speed-label' : 'halt-label';
    element.textContent = text;
    element.style.fontSize = fontSize;
    this.haltLabels.set(
      marker.id,
      // Viewport-aligned so the caption stays upright and readable while
      // rotateToHeading swings the world underneath it.
      new gl.Marker({ element, offset: [0, 22], rotationAlignment: 'viewport' })
        .setLngLat([marker.lng, marker.lat])
        .addTo(map),
    );
  }

  /**
   * Whether this marker's heading is trustworthy enough to show.
   *
   * A halted vehicle isn't heading anywhere, and a stale or offline device's
   * course can be hours old -- pointing an arrow either way presents old or
   * meaningless data as a current fact. Always true for a `current`-kind
   * marker (device-detail's replay dot), whose status is derived from the
   * *shown* fix and so reads "stale" against wall-clock now through almost
   * an entire replay; `halted` already gates those correctly frame by frame.
   */
  private headingShown(marker: MapMarker): boolean {
    const hasCourse = marker.courseDeg !== null && marker.courseDeg !== undefined;
    return (
      hasCourse &&
      !marker.halted &&
      (marker.kind === 'current' || marker.status === 'live' || marker.status === 'idle')
    );
  }

  private screenRotation(marker: MapMarker): number {
    return this.headingShown(marker) ? Math.round(marker.courseDeg!) : 0;
  }

  private stopAnimating(id: string): void {
    const frame = this.moveFrames.get(id);
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      this.moveFrames.delete(id);
    }
  }

  /**
   * Glide `pin` to its new position instead of letting it jump, and carry a
   * followed camera along the same path frame for frame -- which is why the
   * follow effect reads markers() untracked in this mode.
   */
  private animateMarkerTo(pin: GlMarker, id: string, lat: number, lng: number): void {
    const from = pin.getLngLat();
    if (from.lat === lat && from.lng === lng) {
      return;
    }
    this.stopAnimating(id);

    const fromLat = from.lat;
    const fromLng = from.lng;
    const start = performance.now();
    const follow =
      this.follow() &&
      !this.userMovedMap &&
      !this.map?.isZooming() &&
      (this.followId() ?? this.selectedId()) === id;

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / MOVE_DURATION_MS);
      // Ease-out: quick off the mark, settling into the new point rather
      // than arriving at full speed and stopping dead.
      const eased = 1 - (1 - t) ** 3;
      const nextLat = fromLat + (lat - fromLat) * eased;
      const nextLng = fromLng + (lng - fromLng) * eased;
      pin.setLngLat([nextLng, nextLat]);
      if (follow) {
        // Never an animated move: at this frame rate a fresh camera
        // animation started every 16ms cancels the one before it and the
        // map judders. The motion is already smooth because the positions
        // themselves arrive smoothly. The *bearing* is eased separately in
        // faceHeading, which runs far less often.
        this.programmatic(() => this.map?.jumpTo({ center: [nextLng, nextLat] }));
      }
      if (t < 1) {
        this.moveFrames.set(id, requestAnimationFrame(step));
      } else {
        this.moveFrames.delete(id);
      }
    };
    this.moveFrames.set(id, requestAnimationFrame(step));
  }

  private clearOverlays(which: 'trail' | 'points'): void {
    const overlays = which === 'trail' ? this.trailOverlays : this.pointOverlays;
    for (const overlay of overlays) {
      overlay.remove();
    }
    if (which === 'trail') {
      this.trailOverlays = [];
    } else {
      this.pointOverlays = [];
    }
  }

  private setGeoJson(id: string, data: FeatureCollection): void {
    const map = this.map;
    if (!map || !this.styleReady) {
      return;
    }
    const source = map.getSource(id) as GeoJSONSource | undefined;
    if (source) {
      source.setData(data);
    }
  }

  /** Thin lines for every vehicle that has moved since the map was opened, behind the selected trail. */
  private syncTrails(): void {
    if (!this.map || !this.styleReady) {
      return;
    }
    this.ensureTrailLayers(this.trailColors());
    this.setGeoJson('live-trails', {
      type: 'FeatureCollection',
      features: this.trails()
        .filter((trail) => trail.points.length >= 2)
        .map((trail) => ({
          type: 'Feature' as const,
          properties: { color: trail.color },
          geometry: { type: 'LineString' as const, coordinates: trail.points.map(([la, ln]) => [ln, la]) },
        })),
    });
  }

  private syncTrack(): void {
    const gl = this.gl;
    const map = this.map;
    if (!gl || !map || !this.styleReady) {
      return;
    }

    this.clearOverlays('trail');
    // A basemap swap drops the layers; syncTrack re-runs after it, so the live lines come back too.
    this.syncTrails();

    const track = this.track();
    const palette = this.trailColors();
    const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };

    this.ensureTrailLayers(palette);

    if (!track || track.points.length < 2) {
      this.setGeoJson('trail-line', empty);
      this.setGeoJson('trail-gap', empty);
      this.setGeoJson('trail-ends', empty);
      return;
    }

    const points = track.points.map((p) => [p[0], p[1]] as [number, number]);

    // The trip's two ends, as the Android app draws them: green start and red
    // end teardrops, tip on the spot. A map layer, not DOM markers, so they
    // stay exactly on their points at every zoom.
    if (this.tripEnds()) {
      const first = points[0];
      const last = points[points.length - 1];
      this.setGeoJson('trail-ends', {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { pin: 'trail-pin-start' }, geometry: { type: 'Point', coordinates: [first[1], first[0]] } },
          { type: 'Feature', properties: { pin: 'trail-pin-end' }, geometry: { type: 'Point', coordinates: [last[1], last[0]] } },
        ],
      });
    } else {
      this.setGeoJson('trail-ends', empty);
    }

    // One line per stretch the device actually reported through, rather than
    // one line through everything it ever sent. Where the data breaks --
    // signal lost, battery flat -- a solid line would assert a journey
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

    // A single ping isn't a route -- it has no shape to assert one way or
    // the other, and left in it would still anchor a dashed connector on
    // either side as if it were a real stretch of trail.
    const routes = segments.filter((segment) => segment.length >= 2);

    this.setGeoJson('trail-line', {
      type: 'FeatureCollection',
      features: routes.map((segment) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: segment.map(([la, ln]) => [ln, la]) },
      })),
    });

    // The unknown stretches: dashed, dimmer, and deliberately straight.
    // Straight is the honest shape -- the one line that claims nothing about
    // which roads were used.
    const gapFeatures: Feature[] = [];
    for (let i = 1; i < routes.length; i++) {
      const from = routes[i - 1][routes[i - 1].length - 1];
      const to = routes[i][0];
      gapFeatures.push({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [from[1], from[0]],
            [to[1], to[0]],
          ],
        },
      });
    }
    this.setGeoJson('trail-gap', { type: 'FeatureCollection', features: gapFeatures });

    // Direction arrows are the 'trail-arrows' layer (ensureTrailLayers): small
    // chevrons repeated along the line and turned with it, as the Android app
    // draws them, so they follow the line at every zoom.

    // Where the trail starts and ends, so a loop is readable. A trip's own
    // start and end pins (above) already say this.
    if (!this.tripEnds()) {
      const [start] = points;
      const end = points[points.length - 1];
      this.trailOverlays.push(
        this.endpointMarker(start, '#94a3b8', palette.outline, 'Start of trail'),
        this.endpointMarker(end, palette.line, palette.outline, 'Most recent position'),
      );
    }
  }

  private endpointMarker(
    at: [number, number],
    fill: string,
    outline: string,
    title: string,
  ): GlMarker {
    const element = document.createElement('span');
    element.className = 'trail-endpoint';
    element.title = title;
    element.style.cssText =
      `width:10px;height:10px;border-radius:50%;display:block;` +
      `background:${fill};border:2px solid ${outline};box-sizing:content-box`;
    return new this.gl!.Marker({ element }).setLngLat([at[1], at[0]]).addTo(this.map!);
  }

  /**
   * Source/layer scaffolding for the trail and its fixes.
   *
   * Idempotent, and re-run after every style swap: setStyle drops everything
   * the style itself did not declare, so these have to be put back before
   * any data can be handed to them.
   */
  private ensureTrailLayers(palette: { line: string; dot: string; outline: string }): void {
    const map = this.map;
    if (!map) {
      return;
    }
    const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };

    this.ensureTrailImages(map);
    for (const id of ['live-trails', 'trail-line', 'trail-gap', 'trail-points', 'trail-ends', 'viewer-accuracy']) {
      if (!map.getSource(id)) {
        map.addSource(id, { type: 'geojson', data: empty });
      }
    }

    // Behind every other line: where each vehicle has been since the live map was opened.
    if (!map.getLayer('live-trails')) {
      map.addLayer({
        id: 'live-trails',
        type: 'line',
        source: 'live-trails',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.75 },
      });
    }
    if (!map.getLayer('viewer-accuracy')) {
      map.addLayer({
        id: 'viewer-accuracy',
        type: 'fill',
        source: 'viewer-accuracy',
        paint: { 'fill-color': CURRENT_BLUE, 'fill-opacity': 0.12 },
      });
    }
    if (!map.getLayer('trail-gap')) {
      map.addLayer({
        id: 'trail-gap',
        type: 'line',
        source: 'trail-gap',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': GAP_COLOR,
          'line-width': GAP_WIDTH,
          'line-dasharray': [2, 2],
        },
      });
    }
    // As the app draws it: a white casing under a solid line.
    if (!map.getLayer('trail-line-casing')) {
      map.addLayer({
        id: 'trail-line-casing',
        type: 'line',
        source: 'trail-line',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ROUTE_CASING_COLOR, 'line-width': ROUTE_CASING_WIDTH },
      });
    }
    if (!map.getLayer('trail-line')) {
      map.addLayer({
        id: 'trail-line',
        type: 'line',
        source: 'trail-line',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': this.track()?.color ?? palette.line,
          'line-width': ROUTE_WIDTH,
        },
      });
    } else {
      map.setPaintProperty('trail-line', 'line-color', this.track()?.color ?? palette.line);
    }
    if (!map.getLayer('trail-points')) {
      map.addLayer({
        id: 'trail-points',
        type: 'circle',
        source: 'trail-points',
        paint: {
          'circle-radius': ['case', ['get', 'halted'], 4.5, 3.5],
          'circle-color': ['case', ['get', 'halted'], HALTED_INDIGO, palette.dot],
          // A stop shows the P pin (a DOM mark, syncPoints) instead of a dot.
          'circle-opacity': ['case', ['get', 'halted'], 0, 0.9],
          'circle-stroke-opacity': ['case', ['get', 'halted'], 0, 1],
          'circle-stroke-width': ['case', ['get', 'halted'], 1.5, 1],
          'circle-stroke-color': ['case', ['get', 'halted'], '#ffffff', palette.outline],
        },
      });

      // MapLibre hit-tests the drawn geometry exactly, and a 3.5px dot is
      // almost impossible to land on. This invisible companion is the click
      // target -- opacity 0 still answers queryRenderedFeatures, where
      // visibility:none would not. It is what the raster build got free from
      // Leaflet's own wider tolerance around a circleMarker.
      map.addLayer({
        id: 'trail-points-hit',
        type: 'circle',
        source: 'trail-points',
        paint: { 'circle-radius': 11, 'circle-color': '#000000', 'circle-opacity': 0 },
      });

      this.bindPointHandlers(map);
    } else {
      map.setPaintProperty('trail-points', 'circle-color', [
        'case',
        ['get', 'halted'],
        HALTED_INDIGO,
        palette.dot,
      ]);
      map.setPaintProperty('trail-points', 'circle-stroke-color', [
        'case',
        ['get', 'halted'],
        '#ffffff',
        palette.outline,
      ]);
    }

    // The Android app's route marks, drawn by the map itself so they stay on
    // their spots at every zoom: chevrons along the line (left out when zoomed
    // far out), blue P pins on stops, green and red teardrops on a trip's ends.
    if (!map.getLayer('trail-arrows')) {
      map.addLayer({
        id: 'trail-arrows',
        type: 'symbol',
        source: 'trail-line',
        minzoom: ARROW_MIN_ZOOM,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': ARROW_SPACING_PX,
          'icon-image': 'trail-chevron',
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': false,
          'icon-ignore-placement': true,
          'icon-padding': 4,
        },
      });
    }
    if (!map.getLayer('trail-ends')) {
      map.addLayer({
        id: 'trail-ends',
        type: 'symbol',
        source: 'trail-ends',
        layout: {
          'icon-image': ['get', 'pin'],
          'icon-anchor': 'bottom',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      });
    }
  }

  /**
   * The route marks' pictures, drawn once per style (a style swap drops them),
   * in the Android app's shapes and colours (ui/map/MapLayers.kt).
   */
  private ensureTrailImages(map: GlMap): void {
    for (const [layerName, mark] of [
      ['trail-chevron', 'chevron'],
      ['trail-pin-start', 'start'],
      ['trail-pin-end', 'end'],
    ] as const) {
      if (map.hasImage(layerName)) {
        continue;
      }
      const canvas = historyMarkCanvas(mark);
      const image = canvas?.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height);
      if (image) {
        map.addImage(layerName, image, { pixelRatio: HISTORY_MARK_RATIO });
      }
    }
  }

  /**
   * Click-to-select and hover details for the trail's fixes.
   *
   * Bound once for the life of the map rather than inside the layer-building
   * branch above: a theme change swaps the whole style, which drops every
   * layer and rebuilds it, and re-registering here each time would leave a
   * second handler emitting a second pointClick for every stop.
   */
  private bindPointHandlers(map: GlMap): void {
    if (this.pointHandlersBound) {
      return;
    }
    this.pointHandlersBound = true;

    map.on('click', 'trail-points-hit', (event) => {
      const id = event.features?.[0]?.properties?.['id'];
      const numericId = typeof id === 'number' ? id : Number(id);
      if (Number.isFinite(numericId)) {
        this.pointClick.emit(numericId);
      }
    });

    // The hover caption the raster build binds as a tooltip on any fix that
    // is not a stop; a stop already shows its duration permanently.
    map.on('mousemove', 'trail-points-hit', (event) => {
      map.getCanvas().style.cursor = 'pointer';
      const feature = event.features?.[0];
      const label = feature?.properties?.['label'];
      if (feature?.properties?.['stop'] || typeof label !== 'string' || !label) {
        this.pointPopup?.remove();
        return;
      }
      const popup = (this.pointPopup ??= new this.gl!.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 12,
      }));
      popup.setLngLat(event.lngLat).setText(label).addTo(map);
    });

    map.on('mouseleave', 'trail-points-hit', () => {
      map.getCanvas().style.cursor = '';
      this.pointPopup?.remove();
    });
  }

  /** The trail's individual fixes, plus a permanent label on each stop. */
  private syncPoints(): void {
    const map = this.map;
    if (!map || !this.styleReady) {
      return;
    }
    this.ensureTrailLayers(this.trailColors());

    const points = this.points();
    // Only stops get a dot here, unlike the raster build which marks every
    // fix: the line already shows the path taken, so a dot per fix is noise
    // on a dense trail, and the stops are the part worth picking out.
    const stops = points.filter((point) => point.halted);
    this.setGeoJson('trail-points', {
      type: 'FeatureCollection',
      features: stops.map((point) => ({
        type: 'Feature',
        properties: {
          id: point.id,
          halted: !!point.halted,
          label: point.label ?? '',
          // Recent stops carry permanent duration captions. Older halted dots
          // stay clickable and reveal their duration through the selected pin.
          stop: point.haltedMinutes != null,
        },
        geometry: { type: 'Point', coordinates: [point.lng, point.lat] },
      })),
    });

    // These are DOM markers, not style layers, so replacing the GeoJSON
    // above leaves them behind -- without this each sync stacks another copy
    // on top of the last and stops from an earlier trip never go away.
    this.clearOverlays('points');

    // Each recent stop, as in the app: a blue P pin with its duration above
    // it, or a capsule when long or merged. Older halted dots remain on the
    // trail unmarked and are still clickable.
    map.getContainer().style.setProperty('--park-pin-scale', String(parkPinScale(map.getZoom())));
    for (const point of points) {
      if (point.haltedMinutes == null) {
        continue;
      }
      const { element, anchor } = haltMarkElement(
        formatDurationMin(point.haltedMinutes),
        point.haltedCount,
        point.haltedMinutes,
      );
      element.addEventListener('click', (event) => {
        event.stopPropagation();
        this.pointClick.emit(point.id);
      });
      this.pointOverlays.push(
        new this.gl!.Marker({ element, anchor, rotationAlignment: 'viewport' })
          .setLngLat([point.lng, point.lat])
          .addTo(map),
      );
    }
  }

  /**
   * The viewer's own position: a blue dot inside a translucent circle of the
   * reported accuracy. Drawing the accuracy is the honest part -- a bare dot
   * claims a precision the browser has not offered, and indoors that radius
   * is often hundreds of metres.
   */
  private syncViewer(): void {
    const gl = this.gl;
    const map = this.map;
    if (!gl || !map) {
      return;
    }

    this.viewerMarker?.remove();
    this.viewerMarker = undefined;

    const viewer = this.viewer();
    if (!viewer) {
      this.setGeoJson('viewer-accuracy', { type: 'FeatureCollection', features: [] });
      return;
    }

    if (this.styleReady) {
      this.ensureTrailLayers(this.trailColors());
      this.setGeoJson('viewer-accuracy', {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [geodesicCircle(viewer.lat, viewer.lng, viewer.accuracy)],
            },
          },
        ],
      });
    }

    const element = document.createElement('span');
    element.className = 'viewer-dot';
    element.title = 'Your location';
    this.viewerMarker = new gl.Marker({ element, rotationAlignment: 'viewport' })
      .setLngLat([viewer.lng, viewer.lat])
      .setPopup(
        new gl.Popup({ offset: 14 }).setText(`You are here (±${Math.round(viewer.accuracy)} m)`),
      )
      .addTo(map);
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
    this.map?.resize();
    this.fit();
    requestAnimationFrame(() => {
      if (!this.userMovedMap) {
        this.map?.resize();
        this.fit();
      }
    });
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
   * Where the camera is, for the engine being switched to -- see the
   * Leaflet engine's camera(). Zoom goes out on Leaflet's 256px-tile scale:
   * MapLibre's 512px vector tiles show at zoom z what Leaflet shows at z+1,
   * so passing it raw landed a whole level further out on every switch.
   */
  camera(): { lat: number; lng: number; zoom: number; held: boolean; focus: boolean } | null {
    const center = this.map?.getCenter();
    return center && this.map
      ? {
          lat: center.lat,
          lng: center.lng,
          zoom: this.map.getZoom() + 1,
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
    this.programmatic(() =>
      map.jumpTo({ center: [camera.lng, camera.lat], zoom: Math.max(camera.zoom - 1, 0) }),
    );
    this.userMovedMap = camera.held;
  }

  /** Bring the viewer's own position into view. */
  centreOnViewer(): void {
    const viewer = this.viewer();
    const map = this.map;
    if (!viewer || !map) {
      return;
    }
    this.programmatic(() =>
      map.easeTo({ center: [viewer.lng, viewer.lat], zoom: Math.max(map.getZoom(), 14) }),
    );
  }

  /**
   * Fence outlines, as one GeoJSON source. Circles become 64-sided polygons
   * via the same geodesicCircle the accuracy ring uses. Like the trail, the
   * layers are re-added after every style swap (see the 'style.load'
   * handler), and slotted under the trail so a route is never hidden.
   */
  private syncGeofences(): void {
    const map = this.map;
    if (!map || !this.styleReady) {
      return;
    }
    if (!map.getSource('geofences')) {
      map.addSource('geofences', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    }
    const below = ['viewer-accuracy', 'trail-gap', 'trail-line'].find((id) => map.getLayer(id));
    if (!map.getLayer('geofence-fill')) {
      map.addLayer(
        {
          id: 'geofence-fill',
          type: 'fill',
          source: 'geofences',
          paint: { 'fill-color': GEOFENCE_COLOR, 'fill-opacity': 0.08 },
        },
        below,
      );
    }
    if (!map.getLayer('geofence-line')) {
      map.addLayer(
        {
          id: 'geofence-line',
          type: 'line',
          source: 'geofences',
          layout: { 'line-join': 'round' },
          paint: { 'line-color': GEOFENCE_COLOR, 'line-width': 2 },
        },
        below,
      );
    }
    this.bindGeofenceHandlers(map);

    this.setGeoJson('geofences', geofenceFeatures(this.geofences(), geodesicCircle));
  }

  /** Tapping inside a fence names it -- the raster build's sticky tooltip. */
  private bindGeofenceHandlers(map: GlMap): void {
    if (this.geofenceHandlersBound || !this.gl) {
      return;
    }
    this.geofenceHandlersBound = true;
    map.on('click', 'geofence-fill', (event) => {
      const name = event.features?.[0]?.properties?.['name'];
      if (typeof name === 'string' && name) {
        // setText, not setHTML: a fence name is whatever its owner typed.
        new this.gl!.Popup({ offset: 8 }).setLngLat(event.lngLat).setText(name).addTo(map);
      }
    });
  }

  private syncPin(): void {
    const gl = this.gl;
    const map = this.map;
    if (!gl || !map) {
      return;
    }

    this.dropped?.remove();
    this.dropped = undefined;

    const pin = this.pin();
    if (!pin) {
      return;
    }

    const element = document.createElement('div');
    element.className = 'drop-pin';
    element.innerHTML = '<span class="head"></span>';
    element.title = pin.label;

    this.dropped = new gl.Marker({
      element,
      // Anchored at the tip, which is what the pin is pointing at.
      anchor: 'bottom',
      rotationAlignment: 'viewport',
    })
      .setLngLat([pin.lng, pin.lat])
      .setPopup(
        new gl.Popup({ offset: 32 }).setDOMContent(
          popupFor({ label: pin.label, lat: pin.lat, lng: pin.lng, details: pin.details }),
        ),
      )
      .addTo(map);
  }

  /** Run a view change of our own without it counting as viewer input. */
  private programmatic(change: () => void): void {
    this.movingProgrammatically = true;
    change();
    // Cleared after the animation, since the events arrive during it.
    setTimeout(() => (this.movingProgrammatically = false), 400);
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
    const gl = this.gl;
    const map = this.map;
    if (!gl || !map) {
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
        // One lower than Leaflet's for the same view: 512px vector tiles.
        map.easeTo({ center: [vehicle.lng, vehicle.lat], zoom: Math.max(this.zoom() - 1, FOCUS_ZOOM - 1) });
        return;
      }
      if (points.length === 1) {
        // Same close-in as Leaflet's for the one vehicle on the move.
        const closeIn = this.focusMoving() && this.markers().length > 1;
        const zoom = closeIn ? Math.max(this.zoom(), FOCUS_ZOOM - 1) : this.zoom();
        map.easeTo({ center: [points[0][1], points[0][0]], zoom: Math.max(zoom - 1, 0) });
        return;
      }
      const bounds = new gl.LngLatBounds();
      for (const [lat, lng] of points) {
        bounds.extend([lng, lat]);
      }
      map.fitBounds(bounds, { padding: 56, maxZoom: 14 });
    });
  }

  /**
   * The pin's inner HTML.
   *
   * Deliberately carries no rotation of its own: the heading is applied to
   * the whole marker with setRotation against a map-aligned marker, so the
   * glyph turns with the world and -- once the camera adopts the same
   * bearing -- ends up pointing steadily up the screen. Baking a CSS
   * rotation in here as well would turn it twice.
   */
  private pinHtml(marker: MapMarker, selected: boolean): string {
    const current = marker.kind === 'current';
    const statusColor = current
      ? CURRENT_BLUE
      : (STATUS_COLORS[marker.status] ?? STATUS_COLORS['offline']);
    // Selection and halted both recolour the disc -- selection wins when
    // both are true, since it is the more deliberate, temporary signal.
    const pinColor = selected ? SELECTED_VIOLET : marker.halted ? HALTED_INDIGO : statusColor;

    const showHeading = this.headingShown(marker);
    const arrow = showHeading ? '<span class="dir"><i></i></span>' : '';
    // A soft expanding ring behind a moving vehicle, the same "this one is
    // live" cue map apps use -- gated on the same condition as the heading
    // caret, since both mean a fresh, moving fix.
    const pulse = showHeading || marker.livePulse ? '<span class="pulse"></span>' : '';
    // On top of the disc recolouring above: the badge names the specific
    // reason (parked); colour alone only says "something's different".
    const haltedBadge = marker.halted
      ? `<span class="halted-badge" title="${escapeAttr(this.language.t('map.halted'))}"><i></i><i></i></span>`
      : '';

    const scale = this.scale();
    return (
      `<div class="device-pin${current ? ' current' : ''}${selected ? ' selected' : ''}${showHeading ? ' moving' : ''}${scale <= COMPACT_SCALE ? ' compact' : ''}" ` +
      `style="--pin-color:${pinColor};--marker-scale:${scale};width:${65 * scale}px;height:${65 * scale}px">` +
      `${pulse}${arrow}` +
      `<span class="disc">${vehicleSvg(marker.icon ?? DEFAULT_VEHICLE_ICON, 0, false)}</span>${haltedBadge}` +
      `</div>`
    );
  }
}

/**
 * A closed ring approximating a circle of `metres` around a point, for the
 * accuracy halo -- MapLibre's own circle layer sizes in pixels, which would
 * mean a halo that changes meaning with the zoom level.
 */
function geodesicCircle(lat: number, lng: number, metres: number, steps = 64): [number, number][] {
  const ring: [number, number][] = [];
  const latRad = (lat * Math.PI) / 180;
  const dLat = metres / 111_320;
  const dLng = metres / (111_320 * Math.max(Math.cos(latRad), 1e-6));
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)]);
  }
  return ring;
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
 * template, since MapLibre popups render outside the component tree and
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
 * marker markup MapLibre renders. The dictionaries are ours, but building
 * markup by concatenation without escaping is the habit worth not forming. */
function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
