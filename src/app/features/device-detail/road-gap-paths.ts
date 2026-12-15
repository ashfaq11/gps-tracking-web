import { DestroyRef, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable, Subscription, catchError, of } from 'rxjs';
import { Fix, RoadPathAnswer } from '../../core/models';
import { gapKey, gapQuery, roadGapIndices } from '../../shared/map/road-gaps';

/** The server routes at most this many gaps per request. */
export const ROAD_PATH_BATCH = 30;
/** A gap still being routed is asked about again after this long... */
export const ROAD_PATH_RETRY_MS = 3000;
/** ...this many times at most, so a busy routing service can't keep the page polling. */
export const ROAD_PATH_MAX_TRIES = 8;

type Path = readonly (readonly [number, number])[];

/**
 * The likely road across each gap in a route (road-gaps.ts), fetched from
 * GET /road-paths as the route loads. `gaps` and `paths` feed MapTrack: only
 * gaps with a road are cut and drawn along it; the rest stay as they were.
 * Must be created in an injection context (a component field).
 */
export class RoadGapPaths {
  /** query -> road, or null when the server found no plausible one. */
  private readonly known = new Map<string, Path | null>();
  private readonly tries = new Map<string, number>();
  private readonly asking = new Set<string>();
  private readonly version = signal(0);
  private readonly requests = new Set<Subscription>();
  private retry: ReturnType<typeof setTimeout> | null = null;

  private readonly found = computed(() => {
    this.version();
    const fixes = this.fixes();
    const gaps: number[] = [];
    const paths = new Map<string, Path>();
    for (const i of roadGapIndices(fixes)) {
      const road = this.known.get(gapQuery(fixes[i - 1], fixes[i]));
      if (road) {
        gaps.push(i);
        paths.set(gapKey([fixes[i - 1].latitude, fixes[i - 1].longitude], [fixes[i].latitude, fixes[i].longitude]), road);
      }
    }
    return { gaps, paths };
  });
  /** Indices i where fixes[i - 1] -> fixes[i] has a road to draw. */
  readonly gaps = computed(() => this.found().gaps);
  /** Those roads, by gapKey(from, to). */
  readonly paths = computed(() => this.found().paths);

  constructor(
    private readonly fixes: Signal<readonly Fix[]>,
    private readonly fetch: (gaps: string[]) => Observable<RoadPathAnswer[]>,
  ) {
    effect(() => {
      const fixes = this.fixes();
      untracked(() => this.load(fixes));
    });
    inject(DestroyRef).onDestroy(() => {
      this.requests.forEach((r) => r.unsubscribe());
      if (this.retry) {
        clearTimeout(this.retry);
      }
    });
  }

  private load(fixes: readonly Fix[]): void {
    const wanted = roadGapIndices(fixes)
      .map((i) => gapQuery(fixes[i - 1], fixes[i]))
      .filter((q) => !this.known.has(q) && !this.asking.has(q) && (this.tries.get(q) ?? 0) < ROAD_PATH_MAX_TRIES);
    const unique = [...new Set(wanted)];
    for (let at = 0; at < unique.length; at += ROAD_PATH_BATCH) {
      this.ask(unique.slice(at, at + ROAD_PATH_BATCH));
    }
  }

  private ask(queries: string[]): void {
    queries.forEach((q) => {
      this.asking.add(q);
      this.tries.set(q, (this.tries.get(q) ?? 0) + 1);
    });
    // An answer can arrive synchronously (a cached or test Observable), before
    // `request` is assigned, so the subscription is looked up, not captured.
    let request: Subscription | undefined = undefined;
    request = this.fetch(queries)
      .pipe(catchError(() => of(null)))
      .subscribe((answers) => {
        if (request) {
          this.requests.delete(request);
        }
        queries.forEach((q) => this.asking.delete(q));
        let waiting = !answers;
        queries.forEach((q, i) => {
          const answer = answers?.[i];
          if (!answer || answer.pending) {
            waiting = true;
          } else {
            this.known.set(q, answer.path);
          }
        });
        this.version.update((v) => v + 1);
        if (waiting && !this.retry) {
          this.retry = setTimeout(() => {
            this.retry = null;
            this.load(this.fixes());
          }, ROAD_PATH_RETRY_MS);
        }
      });
    if (!request.closed) {
      this.requests.add(request);
    }
  }
}
