import { Injectable, inject, signal } from '@angular/core';

import { KeyValueStore, browserStore } from '../shared/map/tile-fallback';
import { Language } from './language.service';

/** How long "Map source unavailable" stays on screen. */
const NOTICE_MS = 7000;

/**
 * The bits of the map-source fallback (shared/map/tile-fallback.ts) that both renderers and the
 * wrapper share: where a switch is remembered, and the small notice that says it happened.
 */
@Injectable({ providedIn: 'root' })
export class MapFallback {
  private readonly language = inject(Language);

  /** For the 30-minute memory: sessionStorage, safe when storage is blocked. */
  readonly store: KeyValueStore = browserStore();

  /** The notice on screen now, or null. Shown by the app-map wrapper. */
  readonly notice = signal<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** "Map source unavailable. Switched to {name}." for a few seconds. */
  announce(name: string): void {
    this.notice.set(this.language.t('map.fallback.notice', { name }));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.notice.set(null), NOTICE_MS);
  }
}
