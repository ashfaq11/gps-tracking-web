export function haltLabelFontSize(zoom: number, textLength = 0): number {
  const safeZoom = Number.isFinite(zoom) ? zoom : 13;
  const zoomSize = 0.6875 * 1.2 ** (safeZoom - 13);
  const lengthScale = textLength > 12 ? Math.max(0.78, 12 / textLength) : 1;
  return Math.min(1.6, Math.max(0.4, zoomSize * lengthScale));
}
