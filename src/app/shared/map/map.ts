import { Component, inject, input, output, viewChild } from '@angular/core';

import { MapEngine } from '../../core/map-engine.service';
import { MapMarker, MapPin, MapPoint, MapTrack } from './map.types';
import { MapLeaflet } from './map-leaflet';
import { MapMaplibre } from './map-maplibre';

/**
 * Picks between the two map engines (see MapEngine) without either one's
 * consumer having to know that a choice exists -- every input, output and
 * public method here is a pass-through to whichever child is actually on
 * screen, so `<app-map>` keeps exactly the API it had before this split.
 */
@Component({
  selector: 'app-map',
  imports: [MapLeaflet, MapMaplibre],
  template: `
    @if (engine.current() === 'maplibre') {
      <app-map-maplibre
        [markers]="markers()"
        [track]="track()"
        [points]="points()"
        [pin]="pin()"
        [viewer]="viewer()"
        [selectedId]="selectedId()"
        [followId]="followId()"
        [follow]="follow()"
        [animateMoves]="animateMoves()"
        [rotateToHeading]="rotateToHeading()"
        [autoFit]="autoFit()"
        [zoom]="zoom()"
        [markerScale]="markerScale()"
        (markerClick)="markerClick.emit($event)"
        (pointClick)="pointClick.emit($event)"
      />
    } @else {
      <app-map-leaflet
        [markers]="markers()"
        [track]="track()"
        [points]="points()"
        [pin]="pin()"
        [viewer]="viewer()"
        [selectedId]="selectedId()"
        [followId]="followId()"
        [follow]="follow()"
        [animateMoves]="animateMoves()"
        [autoFit]="autoFit()"
        [zoom]="zoom()"
        [markerScale]="markerScale()"
        (markerClick)="markerClick.emit($event)"
        (pointClick)="pointClick.emit($event)"
      />
    }
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
    }

    app-map-leaflet,
    app-map-maplibre {
      display: block;
      height: 100%;
    }
  `,
})
export class MapView {
  protected readonly engine = inject(MapEngine);

  readonly markers = input<readonly MapMarker[]>([]);
  readonly track = input<MapTrack | null>(null);
  readonly points = input<readonly MapPoint[]>([]);
  readonly pin = input<MapPin | null>(null);
  readonly viewer = input<{ lat: number; lng: number; accuracy: number } | null>(null);
  readonly selectedId = input<string | null>(null);
  readonly followId = input<string | null>(null);
  readonly follow = input(false);
  readonly animateMoves = input(false);
  readonly rotateToHeading = input(false);
  readonly autoFit = input(true);
  readonly zoom = input(13);
  readonly markerScale = input(1);

  readonly markerClick = output<string>();
  readonly pointClick = output<number>();

  private readonly leafletChild = viewChild(MapLeaflet);
  private readonly maplibreChild = viewChild(MapMaplibre);

  /** Bring the viewer's own position into view. */
  centreOnViewer(): void {
    this.leafletChild()?.centreOnViewer();
    this.maplibreChild()?.centreOnViewer();
  }
}
