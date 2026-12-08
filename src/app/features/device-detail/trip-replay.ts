import { DestroyRef, Signal, computed, effect, inject, signal } from '@angular/core';

import { fixTime, haversineMetres, parseTime } from '../../core/format';
import { Fix } from '../../core/models';

/**
 * Two consecutive fixes this close together are the same parking spot, not
 * travel. Measured rather than read off `speed_kmh`, because a tracker at
 * rest reports a jittery 1-3 km/h as often as a clean zero, and a halt that
 * only *sometimes* counts as one would play back inconsistently.
 */
export const PARKED_RADIUS_M = 20;

/**
 * The longest a replay will dwell on a single halt, however many fixes the
 * vehicle emitted while it sat there.
 *
 * A parked tracker still heartbeats -- every 30 minutes on the GT06 units
 * here -- and playback gave each of those fixes the same screen time as a
 * fix from a vehicle doing 60 km/h. An overnight stop then swallowed the
 * entire replay: the marker sat motionless while the clock ran, which reads
 * as playback being broken rather than as a van parked outside a depot.
 */
const PARKED_DWELL_MS = 5_000;

/**
 * Trip replay over a day's fixes: the play head, its speed, and the
 * animation loop that moves it. Device detail owns the data and the map;
 * this owns only playback. Create it in an injection context (a field
 * initializer): it registers its own effect and cleanup.
 */
export class TripReplay {
  /**
   * A *fractional* position along `fixes`, or null when showing the live
   * position.
   *
   * Fractional, not an integer index, because a vehicle does not teleport
   * between fixes. 2.4 means "40% of the way from fix 2 to fix 3", and the
   * marker is drawn there -- so it slides along each segment of the trail
   * instead of hopping from point to point once a second.
   */
  readonly at = signal<number | null>(null);

  /** The whole fix the replay head is on or has just passed. */
  readonly index = computed(() => {
    const at = this.at();
    return at === null ? null : Math.floor(at);
  });

  readonly playing = signal(false);

  /**
   * Playback speed as a multiple of real time. Real time itself is useless
   * here -- two hours of history would take two hours -- so the range starts
   * where a journey is watchable and ends where it is a quick scan.
   */
  readonly speeds = [16, 60, 300, 1200, 3600];
  readonly speed = signal(60);

  private readonly medianGapMs = computed(() => {
    const fixes = this.fixes();
    const gaps: number[] = [];
    for (let i = 1; i < fixes.length; i++) {
      const previous = parseTime(fixTime(fixes[i - 1]));
      const current = parseTime(fixTime(fixes[i]));
      if (previous !== null && current !== null && current - previous > 0) {
        gaps.push(current - previous);
      }
    }
    if (!gaps.length) {
      return 10_000;
    }
    gaps.sort((a, b) => a - b);
    const median = gaps[Math.floor(gaps.length / 2)];
    return Math.min(5 * 60_000, Math.max(1_000, median));
  });

  /**
   * Wall-clock milliseconds playback spends crossing each segment
   * `i -> i+1`, so a halt cannot eat the whole replay.
   *
   * Moving segments keep the old uniform cost -- one median gap, divided by
   * the speed multiplier. A *run* of consecutive parked segments is instead
   * given one shared budget of at most PARKED_DWELL_MS, split between them,
   * so the marker crosses a five-minute wait and an eight-hour one in the
   * same few seconds.
   *
   * The cap only ever shortens: `Math.min` against the natural cost means a
   * high multiplier, where a halt is already quicker than the cap, is left
   * exactly as it was. Nothing here stretches a halt to fill five seconds.
   */
  readonly segmentCostsMs = computed<number[]>(() => {
    const fixes = this.fixes();
    const natural = this.medianGapMs() / this.speed();
    const costs = new Array<number>(Math.max(0, fixes.length - 1)).fill(natural);

    let runStart: number | null = null;
    const closeRun = (end: number) => {
      if (runStart === null) {
        return;
      }
      const length = end - runStart;
      // A halt at either end of the window costs nothing at all. Neither is
      // part of the journey: they are however long the vehicle happened to
      // be sat there before the period being watched began, and however
      // long it has been sat there since. Seconds spent on them are seconds
      // watching a motionless marker either side of everything that
      // actually happened -- so playback starts where the vehicle starts
      // and ends where it stops.
      //
      // A halt *within* the journey is a real event and stays visible, but
      // capped as a whole and shared out: the marker crosses the entire
      // stop in five seconds, not five seconds per fix in it.
      const atEdge = runStart === 0 || end === costs.length;
      const perSegment = atEdge ? 0 : Math.min(natural * length, PARKED_DWELL_MS) / length;
      costs.fill(perSegment, runStart, end);
      runStart = null;
    };

    for (let i = 0; i < costs.length; i++) {
      if (haversineMetres(fixes[i], fixes[i + 1]) <= PARKED_RADIUS_M) {
        runStart ??= i;
      } else {
        closeRun(i);
      }
    }
    closeRun(costs.length);

    return costs;
  });

  /** How long a full playback takes at the current speed. */
  readonly duration = computed(() => {
    const costs = this.segmentCostsMs();
    // Summed rather than derived from the fix count: halts are compressed,
    // so the two no longer agree and the label should say what playback
    // will actually do.
    const seconds = Math.round(costs.reduce((total, cost) => total + cost, 0) / 1000);
    return seconds < 60 ? `${seconds}s` : `${Math.round(seconds / 60)} min`;
  });

  /** Trail up to the replay head, so the route draws itself as it plays. */
  readonly progress = computed(() => {
    const index = this.index();
    const fixes = this.fixes();
    return index === null || !fixes.length ? 1 : (index + 1) / fixes.length;
  });

  /** @param fixes the day's fixes, oldest first. */
  constructor(private readonly fixes: Signal<Fix[]>) {
    // Playback advances on animation frames rather than a timer, and by a
    // fraction of a fix rather than a whole one. A timer stepping whole
    // fixes made the marker hop from point to point -- at any speed slow
    // enough to follow, each hop was a visible teleport. Driving the
    // position from elapsed time instead lets it travel the straight line
    // between fixes, and the browser schedules the frames.
    let frame: number | undefined;
    const stop = () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
    };
    inject(DestroyRef).onDestroy(stop);

    effect(() => {
      const playing = this.playing();
      const costs = this.segmentCostsMs();
      stop();
      if (!playing) {
        return;
      }

      let previous = performance.now();
      const step = (now: number) => {
        const elapsed = now - previous;
        previous = now;

        const end = Math.max(0, this.fixes().length - 1);
        const at = this.at() ?? 0;
        // Elapsed wall-clock time becomes a fraction of the segment the
        // head is on. Per-segment rather than one global rate, because a
        // parked stretch is deliberately crossed faster than a moving one
        // -- see segmentCostsMs.
        //
        // A frame that spans a segment boundary spends its whole budget at
        // the rate of the segment it started in. At 60fps that is a ~16ms
        // misattribution against segments of at least tens of ms, and it
        // does not accumulate: the next frame reads the new segment's cost.
        const index = Math.min(Math.floor(at), costs.length - 1);
        const cost = costs[index];

        // A free segment is a halt at one end of the window -- skip the
        // whole run of them in this one frame rather than a segment per
        // frame, so the jump is instant however many fixes it holds. The
        // run is walked here rather than precomputed because the head can
        // also arrive inside one by being dragged there on the scrubber.
        if (cost === 0) {
          let skip = index;
          while (skip < costs.length && costs[skip] === 0) {
            skip++;
          }
          // All-free means there is no journey here, only a parked
          // vehicle: let the normal end-of-playback path stop it.
          if (skip >= costs.length) {
            this.at.set(end);
            this.playing.set(false);
            return;
          }
          this.at.set(skip);
          frame = requestAnimationFrame(step);
          return;
        }

        const next = at + elapsed / cost;
        if (next >= end) {
          this.at.set(end);
          this.playing.set(false);
          return;
        }
        this.at.set(next);
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
  }

  scrub(value: number): void {
    this.at.set(value);
    // Scrubbing is a deliberate look at one moment; keep it there.
    this.playing.set(false);
  }

  togglePlay(): void {
    const fixes = this.fixes();
    if (!fixes.length) {
      return;
    }
    if (this.playing()) {
      this.playing.set(false);
      return;
    }
    // Restarting from the end replays from the beginning.
    const at = this.at();
    if (at === null || at >= fixes.length - 1) {
      this.at.set(0);
    }
    this.playing.set(true);
  }

  exit(): void {
    this.playing.set(false);
    this.at.set(null);
  }
}
