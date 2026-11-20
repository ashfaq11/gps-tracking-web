/**
 * Halts close together are drawn as ONE marker, not a pile of overlapping badges.
 *
 * A vehicle that parks, moves a little and parks again (a yard, a depot, a loading bay) leaves
 * several halts within a few metres, and their labels printed on top of each other. This groups
 * them for drawing only: the halts list, the stat tiles and the reports still count every halt.
 */

/** One halt, as the history knows it. Times are epoch milliseconds. */
export interface HaltInput {
  /** The id of the halt's middle fix: what the map's point click reports. */
  id: number;
  lat: number;
  lng: number;
  minutes: number;
  from: number;
  to: number;
}

export interface HaltCluster {
  /** The longest member's id: where the badge is drawn, and what clicking it reports. */
  id: number;
  lat: number;
  lng: number;
  count: number;
  totalMinutes: number;
  from: number;
  to: number;
  /** Oldest first. */
  members: readonly HaltInput[];
}

/** Halts this close to a group's first halt join it. */
export const HALT_CLUSTER_NEAR_M = 35;
/** Zoomed out, badges collide over a wider area, so the circle is wider. */
export const HALT_CLUSTER_FAR_M = 80;
/** Below this zoom the wider circle applies. */
export const HALT_CLUSTER_ZOOM = 15;

export function haltClusterRadius(zoom: number): number {
  return zoom < HALT_CLUSTER_ZOOM ? HALT_CLUSTER_FAR_M : HALT_CLUSTER_NEAR_M;
}

function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Greedy grouping in time order: a halt joins the first group whose FIRST halt is within `radiusM`. */
export function clusterHalts(
  halts: readonly HaltInput[],
  radiusM: number = HALT_CLUSTER_NEAR_M,
): HaltCluster[] {
  const ordered = [...halts].sort((a, b) => a.from - b.from);
  const groups: HaltInput[][] = [];
  for (const halt of ordered) {
    const group = groups.find(
      (g) => metres(g[0].lat, g[0].lng, halt.lat, halt.lng) <= radiusM,
    );
    if (group) {
      group.push(halt);
    } else {
      groups.push([halt]);
    }
  }
  return groups.map((members) => {
    const longest = members.reduce((best, m) => (m.minutes > best.minutes ? m : best), members[0]);
    return {
      id: longest.id,
      lat: longest.lat,
      lng: longest.lng,
      count: members.length,
      totalMinutes: members.reduce((sum, m) => sum + m.minutes, 0),
      from: Math.min(...members.map((m) => m.from)),
      to: Math.max(...members.map((m) => m.to)),
      members,
    };
  });
}

/** The text on a halt's badge: the duration alone, or "P × 3 · 6h 20m" for a merged group. */
export function haltBadgeText(duration: string, count: number | null | undefined): string {
  return count != null && count > 1 ? `P × ${count} · ${duration}` : duration;
}
