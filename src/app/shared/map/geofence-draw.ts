import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  inject,
  input,
  model,
  untracked,
  viewChild,
} from '@angular/core';
import type { Circle, LayerGroup, Map as LeafletMap, Marker, Polygon } from 'leaflet';

import { environment } from '../../../environments/environment';
import { GeoPoint, Geofence, GeofenceKind } from '../../core/models';
import { Theme } from '../../core/theme.service';
import { cachedTileLayer } from './cached-tile-layer';
import { DEFAULT_VEHICLE_ICON, VehicleIcon, vehicleSvg } from './vehicle-icons';

export interface DrawVehicle {
  id: string;
  label: string;
  lat: number;
  lng: number;
  /** The shape the dashboard map draws for this vehicle. */
  icon?: VehicleIcon;
  /** Heading to turn the glyph to; null/omitted draws it at rest, facing
   * north -- the caller passes one only for a live, moving vehicle, the
   * same rule the fleet map uses. */
  courseDeg?: number | null;
}

const STREETS = {
  url: environment.mapTile.url || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: environment.mapTile.url
    ? environment.mapTile.attribution || ''
    : '&copy; OpenStreetMap contributors',
};

/**
 * The map a geofence is drawn on.
 *
 * Polygon: every tap adds a corner, in order; a corner can be dragged to
 * move it. Circle: a tap places (or moves) the centre, which can also be
 * dragged; the radius comes from the form. Both are two-way `model`s, so
 * the form's Undo/Clear and radius slider and this map stay in step.
 *
 * Leaflet only, not the switchable MapView: drawing needs direct handles
 * on click and drag, and the view-only engines were never built for it.
 */
@Component({
  selector: 'app-geofence-draw',
  template: `<div #canvas class="canvas"></div>`,
  styles: `
    :host {
      display: block;
      position: relative;
      height: 100%;
      min-height: 280px;
      border-radius: var(--radius-sm);
      overflow: hidden;
      border: 1px solid var(--border-strong);
    }

    .canvas {
      position: absolute;
      inset: 0;
    }

    :host ::ng-deep .leaflet-container {
      cursor: crosshair;
    }

    :host ::ng-deep .gf-corner {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #fff;
      border: 3px solid var(--accent);
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
      cursor: grab;
    }

    :host ::ng-deep .gf-corner.first {
      background: var(--accent);
    }

    /* The vehicle as the dashboard map draws it -- its own glyph, centred
       on the position -- with its name tagged underneath. The marker box is
       0x0 at the position, so the glyph's centre is pulled onto it. */
    :host ::ng-deep .gf-vehicle {
      display: flex;
      flex-direction: column;
      align-items: center;
      transform: translate(-50%, -16px);
      width: max-content;
    }

    :host ::ng-deep .gf-vehicle .veh {
      width: 32px;
      height: 32px;
      display: block;
      filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.18));
    }

    :host ::ng-deep .gf-vehicle .name {
      margin-top: 1px;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--accent);
      color: var(--on-accent);
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
    }
  `,
})
export class GeofenceDraw implements AfterViewInit, OnDestroy {
  private readonly theme = inject(Theme);

  readonly kind = input<GeofenceKind>('polygon');
  readonly vertices = model<GeoPoint[]>([]);
  readonly center = model<GeoPoint | null>(null);
  readonly radiusM = input(500);
  /** Where the chosen vehicles are now -- something to draw around. */
  readonly vehicles = input<DrawVehicle[]>([]);
  /** Other geofences, drawn faintly for reference. */
  readonly others = input<Geofence[]>([]);

  private readonly canvas = viewChild.required<ElementRef<HTMLDivElement>>('canvas');

  private L?: typeof import('leaflet');
  private map?: LeafletMap;
  private shapeLayer?: LayerGroup;
  private vehicleLayer?: LayerGroup;
  private otherLayer?: LayerGroup;
  private polygon?: Polygon;
  private circle?: Circle;
  private corners: Marker[] = [];
  private centerMarker?: Marker;
  private framed = false;
  private resize?: ResizeObserver;

  constructor() {
    effect(() => {
      this.theme.accent();
      this.theme.resolved();
      this.kind();
      this.vertices();
      this.center();
      this.radiusM();
      untracked(() => this.drawShape());
    });
    effect(() => {
      this.vehicles();
      untracked(() => this.drawVehicles());
    });
    effect(() => {
      this.others();
      untracked(() => this.drawOthers());
    });
  }

  async ngAfterViewInit(): Promise<void> {
    const mod = await import('leaflet');
    // Same default-export unwrapping map-leaflet.ts needs for prod builds.
    const L = (mod as unknown as { default?: typeof mod }).default ?? mod;
    this.L = L;

    const map = L.map(this.canvas().nativeElement, { zoomSnap: 0.25 }).setView([20.6, 78.9], 5);
    cachedTileLayer(L, STREETS.url, { maxZoom: 17, maxNativeZoom: 19, attribution: STREETS.attribution }).addTo(map);
    this.map = map;
    this.otherLayer = L.layerGroup().addTo(map);
    this.vehicleLayer = L.layerGroup().addTo(map);
    this.shapeLayer = L.layerGroup().addTo(map);

    map.on('click', (event) => {
      const point = { lat: event.latlng.lat, lng: event.latlng.lng };
      if (this.kind() === 'circle') {
        this.center.set(point);
      } else {
        this.vertices.update((list) => [...list, point]);
      }
    });

    this.resize = new ResizeObserver(() => map.invalidateSize());
    this.resize.observe(this.canvas().nativeElement);

    this.drawOthers();
    this.drawVehicles();
    this.drawShape();
    this.frame();
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
    this.map?.remove();
  }

  /** Fit the shape if there is one, else the vehicles -- once, on open. */
  private frame(): void {
    const L = this.L;
    const map = this.map;
    if (!L || !map || this.framed) {
      return;
    }
    const points: [number, number][] = [];
    if (this.kind() === 'circle' && this.center()) {
      const c = this.center()!;
      const bounds = L.latLng(c.lat, c.lng).toBounds(this.radiusM() * 2.4);
      map.fitBounds(bounds);
      this.framed = true;
      return;
    }
    for (const v of this.vertices()) {
      points.push([v.lat, v.lng]);
    }
    if (!points.length) {
      for (const v of this.vehicles()) {
        points.push([v.lat, v.lng]);
      }
    }
    if (!points.length) {
      return;
    }
    this.framed = true;
    if (points.length === 1) {
      map.setView(points[0], 15);
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
    }
  }

  private drawShape(): void {
    const L = this.L;
    const layer = this.shapeLayer;
    if (!L || !layer) {
      return;
    }
    layer.clearLayers();
    this.polygon = undefined;
    this.circle = undefined;
    this.corners = [];
    this.centerMarker = undefined;

    const fenceColor = getComputedStyle(document.documentElement).getPropertyValue('--accent-strong').trim() || '#0b5f59';
    const style = { color: fenceColor, weight: 3, fillColor: fenceColor, fillOpacity: 0.12 };

    if (this.kind() === 'circle') {
      const c = this.center();
      if (!c) {
        return;
      }
      this.circle = L.circle([c.lat, c.lng], { ...style, radius: this.radiusM() }).addTo(layer);
      // Clicks on the shape still place the centre, not swallowed by it.
      this.circle.on('click', (e) => this.map?.fire('click', e));
      const marker = L.marker([c.lat, c.lng], {
        draggable: true,
        icon: L.divIcon({ className: '', html: '<div class="gf-corner first"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }),
      }).addTo(layer);
      marker.on('drag', () => this.circle?.setLatLng(marker.getLatLng()));
      marker.on('dragend', () => {
        const at = marker.getLatLng();
        this.center.set({ lat: at.lat, lng: at.lng });
      });
      this.centerMarker = marker;
      return;
    }

    const points = this.vertices();
    if (!points.length) {
      return;
    }
    const latlngs = points.map((p) => [p.lat, p.lng] as [number, number]);
    if (points.length >= 3) {
      this.polygon = L.polygon(latlngs, style).addTo(layer);
    } else {
      this.polygon = L.polygon(latlngs, { ...style, fillOpacity: 0 }).addTo(layer);
    }
    this.polygon.on('click', (e) => this.map?.fire('click', e));

    points.forEach((p, index) => {
      const marker = L.marker([p.lat, p.lng], {
        draggable: true,
        icon: L.divIcon({
          className: '',
          html: `<div class="gf-corner${index === 0 ? ' first' : ''}"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        }),
      }).addTo(layer);
      marker.on('drag', () => {
        const moved = this.corners.map((m) => m.getLatLng());
        this.polygon?.setLatLngs(moved);
      });
      marker.on('dragend', () => {
        this.vertices.set(this.corners.map((m) => ({ lat: m.getLatLng().lat, lng: m.getLatLng().lng })));
      });
      this.corners.push(marker);
    });
  }

  private drawVehicles(): void {
    const L = this.L;
    const layer = this.vehicleLayer;
    if (!L || !layer) {
      return;
    }
    layer.clearLayers();
    for (const v of this.vehicles()) {
      const label = v.label.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
      const rotate = v.courseDeg !== null && v.courseDeg !== undefined;
      const glyph = vehicleSvg(v.icon ?? DEFAULT_VEHICLE_ICON, Math.round(v.courseDeg ?? 0), rotate);
      L.marker([v.lat, v.lng], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: `<div class="gf-vehicle">${glyph}<span class="name">${label}</span></div>`,
          iconSize: [0, 0],
        }),
      }).addTo(layer);
    }
    // Until something is drawn, follow the vehicles being picked -- pick
    // one and the map is already where the geofence needs to go.
    if (!this.hasShape()) {
      this.framed = false;
    }
    this.frame();
  }

  private hasShape(): boolean {
    return this.kind() === 'circle' ? !!this.center() : this.vertices().length > 0;
  }

  private drawOthers(): void {
    const L = this.L;
    const layer = this.otherLayer;
    if (!L || !layer) {
      return;
    }
    layer.clearLayers();
    const style = { color: '#64748b', weight: 1.5, dashArray: '4 4', fillOpacity: 0.04, interactive: false };
    for (const fence of this.others()) {
      if (fence.kind === 'circle' && fence.center && fence.radius_m) {
        L.circle([fence.center.lat, fence.center.lng], { ...style, radius: fence.radius_m }).addTo(layer);
      } else if (fence.vertices?.length) {
        L.polygon(
          fence.vertices.map((p) => [p.lat, p.lng] as [number, number]),
          style,
        ).addTo(layer);
      }
    }
  }
}
