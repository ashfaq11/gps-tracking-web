import { Component, DestroyRef, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';

import { AuthService } from '../../core/auth.service';
import { MapEngine, MapEngineKind } from '../../core/map-engine.service';
import { MapFallback } from '../../core/map-fallback.service';
import { TranslatePipe } from '../pipes/translate.pipe';
import { Loading } from '../ui/loading';
import { Geofence } from '../../core/models';
import { MapMarker, MapPin, MapPoint, MapTrack, MapTrail } from './map.types';
import { MapLeaflet } from './map-leaflet';
import { MapMaplibre } from './map-maplibre';

interface MapCamera {
  lat: number;
  lng: number;
  /** On Leaflet's 256px-tile scale; the MapLibre engine converts. */
  zoom: number;
  /** The viewer had moved the camera themselves. */
  held: boolean;
  /** Focus was on the vehicle rather than the whole route. */
  focus: boolean;
}

/**
 * Picks between the two map engines (see MapEngine) without either one's
 * consumer having to know that a choice exists -- every input, output and
 * public method here is a pass-through to whichever child is actually on
 * screen, so `<app-map>` keeps exactly the API it had before this split.
 */
@Component({
  selector: 'app-map',
  imports: [MapLeaflet, MapMaplibre, TranslatePipe, Loading],
  template: `
    <!-- Both engines stay mounted for the life of the page, with the
         inactive one hidden, rather than being created and destroyed on
         every switch. MapLibre holds a WebGL context, browsers cap how many
         may exist, and a rebuilt map silently lost its context after a few
         toggles: the map reported style loaded, correct size and a normal
         fit, and drew nothing. One map per page means one context, ever. -->
    <!-- MapLibre (about 1 MB of script, a WebGL context and a style
         download) is only mounted once someone actually picks it: Leaflet
         is the default, and most visits never switch. Once mounted it
         stays, for the single-context reason above. -->
    @if (maplibreMounted()) {
    <div class="pane" [class.inactive]="engine.current() !== 'maplibre'">
      <app-map-maplibre
        [active]="engine.current() === 'maplibre'"
        [markers]="markers()"
        [track]="track()"
        [trails]="trails()"
        [points]="points()"
        [pin]="pin()"
        [viewer]="viewer()"
        [selectedId]="selectedId()"
        [followId]="followId()"
        [follow]="follow()"
        [animateMoves]="animateMoves()"
        [rotateToHeading]="rotateToHeading()"
        [autoFit]="autoFit()"
        [focusMoving]="focusMoving()"
        [zoom]="zoom()"
        [markerScale]="markerScale()"
        [tripEnds]="tripEnds()"
        [geofences]="geofences()"
        (markerClick)="markerClick.emit($event)"
        (pointClick)="pointClick.emit($event)"
        (zoomChange)="onZoom('maplibre', $event)"
      />
    </div>
    }

    <div class="pane" [class.inactive]="engine.current() === 'maplibre'">
      <app-map-leaflet
        [active]="engine.current() !== 'maplibre'"
        [markers]="markers()"
        [track]="track()"
        [trails]="trails()"
        [points]="points()"
        [pin]="pin()"
        [viewer]="viewer()"
        [selectedId]="selectedId()"
        [followId]="followId()"
        [follow]="follow()"
        [animateMoves]="animateMoves()"
        [autoFit]="autoFit()"
        [focusMoving]="focusMoving()"
        [zoom]="zoom()"
        [markerScale]="markerScale()"
        [tripEnds]="tripEnds()"
        [geofences]="geofences()"
        (markerClick)="markerClick.emit($event)"
        (pointClick)="pointClick.emit($event)"
        (zoomChange)="onZoom('leaflet', $event)"
      />
    </div>

    <!-- After the map in DOM order as well as above it in z-index, so it
         stays clickable over either engine's own controls. -->
    <!-- Admins only: which library draws the map is a diagnostic choice,
         and to a customer two unexplained product names over the middle of
         the map are just in the way. -->
    @if (isAdmin()) {
    <div class="segmented engine-switch" role="radiogroup" aria-label="Map engine">
      @for (option of options; track option.kind) {
        <button
          type="button"
          role="radio"
          [attr.aria-checked]="engine.current() === option.kind"
          [class.active]="engine.current() === option.kind"
          (click)="switchEngine(option.kind)"
        >
          {{ option.label }}
        </button>
      }
    </div>
    }

    <!-- A tile source failed and the map moved to the next one (see tile-fallback.ts). -->
    @if (fallback.notice(); as text) {
      <div class="source-notice" role="status">{{ text }}</div>
    }

    <!-- The page is still fetching what goes on the map. -->
    @if (loading()) {
      <div class="map-loading">
        <!-- The app's icon (the Android launcher's tile and pin), as the app shows it while waiting. -->
        <span class="app-mark" aria-hidden="true">
          <svg viewBox="0 0 108 108">
            <defs>
              <linearGradient id="app-mark-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stop-color="#1E3A8A" />
                <stop offset="1" stop-color="#0284C7" />
              </linearGradient>
            </defs>
            <circle cx="54" cy="54" r="54" fill="url(#app-mark-bg)" />
            <path d="M28,82 C36,80 34,70 42,68 C48,66.5 50,72 54,74" stroke="rgba(255,255,255,0.7)" stroke-width="3" stroke-linecap="round" fill="none" />
            <circle cx="28" cy="82" r="3.5" fill="rgba(255,255,255,0.7)" />
            <path d="M54,24 C43.5,24 35,32.3 35,42.6 C35,56 54,76 54,76 C54,76 73,56 73,42.6 C73,32.3 64.5,24 54,24 Z" fill="#fff" />
            <path d="M54,32 L62,52 L54,47.5 L46,52 Z" fill="#0369A1" />
          </svg>
        </span>
        <app-loading>{{ 'map.loading' | translate }}</app-loading>
      </div>
    }

    <!-- The recentre affordance every maps app has: puts the vehicles back
         in frame after panning away, without hunting for them by hand. -->
    <button
      type="button"
      class="recentre"
      [title]="'map.recentre' | translate"
      [attr.aria-label]="'map.recentre' | translate"
      (click)="toggleFocus()"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="3.2" />
        <circle cx="12" cy="12" r="7.4" fill="none" stroke-width="1.8" />
        <path d="M12 1.6v3.2M12 19.2v3.2M1.6 12h3.2M19.2 12h3.2" stroke-width="1.8" />
      </svg>
    </button>
  `,
  styles: `
    .source-notice {
      position: absolute;
      left: 50%;
      bottom: 34px;
      transform: translateX(-50%);
      z-index: 805;
      max-width: calc(100% - 24px);
      padding: 7px 12px;
      border-radius: 8px;
      font-size: 0.8125rem;
      text-align: center;
      color: #fff;
      background: rgba(15, 23, 42, 0.88);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      pointer-events: none;
    }

    /* Mirrors what the single app-map host used to carry, so the extra
       wrapper element does not collapse a map whose parent has no definite
       height. */
    :host {
      display: block;
      position: relative;
      height: 100%;
      min-height: 240px;
      /* Keeps every z-index inside the map -- Leaflet's controls at 1000,
         the engine switch and recentre button at 1100 -- local to it, so
         none of them can climb over the app's header or the phone drawer
         (600). */
      isolation: isolate;
    }

    .pane {
      height: 100%;
    }

    /* Hidden with visibility rather than display:none so the inactive engine
       keeps its layout box. A display:none map measures 0x0, and both
       engines re-fit on resize, so toggling would throw away the framing. */
    .pane.inactive {
      visibility: hidden;
      position: absolute;
      inset: 0;
      pointer-events: none;
    }

    app-map-leaflet,
    app-map-maplibre {
      display: block;
      height: 100%;
    }

    /* Floated over the map rather than given a strip of its own, so it costs
       no map height and leaves no empty card background beside it. Top
       centre is the one corner free in both engines: Leaflet puts zoom top
       left and fullscreen top right, MapLibre the basemap switcher top left.
       The z-index clears Leaflet's controls, which reach 1000. */
    /* Out of the way while a vehicle card is open: sitting above the map's
       own layers, it covered the card's title. Back as soon as it closes. */
    :host:has(.leaflet-popup, .maplibregl-popup) .engine-switch {
      opacity: 0;
      pointer-events: none;
    }

    .engine-switch {
      transition: opacity 0.15s ease;
      position: absolute;
      z-index: 1100;
      top: 8px;
      left: 50%;
      transform: translateX(-50%);
      /* --border reads as a clear grey in light mode and a dark slate in
         dark mode, so the control never washes out against the tiles. */
      background: var(--border);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
    }

    .engine-switch button {
      padding: 3px 10px;
      font-size: 12px;
      line-height: 18px;
      cursor: pointer;
    }

    /* Sits clear of the attribution strip both engines put along the bottom
       edge, and of their own controls in the corners above it. */
    .recentre {
      position: absolute;
      z-index: 1100;
      right: 10px;
      bottom: 30px;
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      padding: 0;
      border: 1px solid var(--border-strong);
      border-radius: 50%;
      background: var(--bg-raised);
      color: var(--text-muted);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
      cursor: pointer;
    }

    .map-loading {
      position: absolute;
      z-index: 1100;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      padding: 8px 14px;
      border-radius: 8px;
      background: var(--bg-raised);
      color: var(--text);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
      pointer-events: none;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .app-mark svg {
      display: block;
      width: 44px;
      height: 44px;
    }

    .recentre:hover {
      color: var(--accent);
    }

    .recentre svg {
      width: 20px;
      height: 20px;
      fill: currentColor;
      stroke: currentColor;
      stroke-linecap: round;
    }
  `,
})
export class MapView {
  protected readonly engine = inject(MapEngine);
  protected readonly fallback = inject(MapFallback);
  protected readonly isAdmin = inject(AuthService).isAdmin;

  /** Both are product names, so they read the same in every language. */
  protected readonly options = [
    { kind: 'leaflet', label: 'Leaflet' },
    { kind: 'maplibre', label: 'MapLibre' },
  ] as const satisfies readonly { kind: MapEngineKind; label: string }[];

  readonly markers = input<readonly MapMarker[]>([]);
  /** Shows "Loading map…" over the map while its data is on the way. */
  readonly loading = input(false);
  readonly track = input<MapTrack | null>(null);
  /** Thin per-vehicle lines behind the markers (the live map). */
  readonly trails = input<readonly MapTrail[]>([]);
  readonly points = input<readonly MapPoint[]>([]);
  readonly pin = input<MapPin | null>(null);
  readonly viewer = input<{ lat: number; lng: number; accuracy: number } | null>(null);
  readonly selectedId = input<string | null>(null);
  readonly followId = input<string | null>(null);
  readonly follow = input(false);
  readonly animateMoves = input(false);
  readonly rotateToHeading = input(false);
  readonly autoFit = input(true);
  /** Frame only the moving vehicles while any are moving. */
  readonly focusMoving = input(false);
  readonly zoom = input(13);
  readonly markerScale = input(1);
  /** Pins at the start and end of the track and at each halt. */
  readonly tripEnds = input(false);
  /** Geofence boundaries, drawn beneath trails and vehicles. */
  readonly geofences = input<readonly Geofence[]>([]);

  readonly markerClick = output<string>();
  readonly pointClick = output<number>();
  readonly zoomChange = output<number>();

  private readonly leafletChild = viewChild(MapLeaflet);
  private readonly maplibreChild = viewChild(MapMaplibre);

  /**
   * Presses recentre once for the viewer, the first time there is anything
   * to frame. The engines' own first fit can land before the map has its
   * final size, or before the history arrives, and leave the vehicle out of
   * view until the button was pressed by hand. Repeated shortly after, as
   * MapLibre loads asynchronously and may not be ready on the first call.
   */
  private autoRecentred = false;
  /** Latches true the first time MapLibre is the engine -- never back. */
  protected readonly maplibreMounted = signal(false);

  constructor() {
    effect(() => {
      if (this.engine.current() === 'maplibre') {
        this.maplibreMounted.set(true);
      }
    });
    const timers: ReturnType<typeof setTimeout>[] = [];
    inject(DestroyRef).onDestroy(() => timers.forEach(clearTimeout));
    effect(() => {
      const hasData = this.markers().length > 0 || !!this.track()?.points.length;
      if (!hasData || !this.autoFit() || this.autoRecentred) {
        return;
      }
      this.autoRecentred = true;
      untracked(() => {
        for (const delay of [0, 350, 1000]) {
          timers.push(setTimeout(() => this.recentre(), delay));
        }
      });
    });
  }

  /** Both engines stay mounted; only the one on show speaks for the zoom. */
  protected onZoom(from: 'leaflet' | 'maplibre', zoom: number): void {
    const active = this.engine.current() === 'maplibre' ? 'maplibre' : 'leaflet';
    if (from === active) {
      this.zoomChange.emit(zoom);
    }
  }

  switchEngine(kind: MapEngineKind): void {
    if (kind === this.engine.current()) {
      return;
    }
    const camera = this.cameraFor(this.engine.current());
    this.engine.set(kind);
    if (!camera) {
      return;
    }
    requestAnimationFrame(() => this.setCameraFor(kind, camera));
  }

  private cameraFor(kind: MapEngineKind): MapCamera | null {
    return kind === 'maplibre'
      ? (this.maplibreChild()?.camera() ?? null)
      : (this.leafletChild()?.camera() ?? null);
  }

  private setCameraFor(kind: MapEngineKind, camera: MapCamera): void {
    if (kind === 'maplibre') {
      this.maplibreChild()?.setCamera(camera);
    } else {
      this.leafletChild()?.setCamera(camera);
    }
  }

  /** Put the vehicles back in frame on whichever engine is showing. */
  recentre(): void {
    if (this.engine.current() === 'maplibre') {
      this.maplibreChild()?.recentre();
    } else {
      this.leafletChild()?.recentre();
    }
  }

  /** The focus button: vehicle close-up, then the whole route. */
  toggleFocus(): void {
    if (this.engine.current() === 'maplibre') {
      this.maplibreChild()?.toggleFocus();
    } else {
      this.leafletChild()?.toggleFocus();
    }
  }

  /** Bring the viewer's own position into view. */
  centreOnViewer(): void {
    // Both are mounted, so this has to pick the visible one.
    if (this.engine.current() === 'maplibre') {
      this.maplibreChild()?.centreOnViewer();
    } else {
      this.leafletChild()?.centreOnViewer();
    }
  }
}
