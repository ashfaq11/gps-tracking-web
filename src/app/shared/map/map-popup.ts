/* Popup DOM shared by both map engines (map-maplibre.ts and map-leaflet.ts). */

import type { MapMarker } from './map.types';

/**
 * Popups are built as DOM, not an HTML string: a device id is whatever a
 * tracker sent us, and it should never be able to reach innerHTML.
 */
export function popupFor(marker: {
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
export function historyLink(deviceId: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.href = `/devices/${encodeURIComponent(deviceId)}`;
  link.className = 'popup-share';
  link.textContent = '📖 History';
  return link;
}

/**
 * A share link built into every popup -- plain DOM, not an Angular
 * template, since map popups render outside the component tree and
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
export function shareButton(lat: number, lng: number, label: string): HTMLAnchorElement {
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
 * marker markup the map engine renders. The dictionaries are ours, but building
 * markup by concatenation without escaping is the habit worth not forming. */
export function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
