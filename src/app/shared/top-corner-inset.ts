/**
 * Wide screens float the theme / account / notifications buttons in the top-right corner
 * (app.html, `.top-actions-corner`). Page headers step aside for them by its width, which
 * changes with the theme name, the account and the language, so it is measured, not guessed:
 * the width (0 while the corner is hidden on phones) is kept in `--top-corner-w` on <html>.
 * Returns a function that stops watching.
 */
export function watchTopCornerInset(corner: HTMLElement): () => void {
  const root = corner.ownerDocument.documentElement;
  const update = () => {
    const width = Math.ceil(corner.getBoundingClientRect().width);
    root.style.setProperty('--top-corner-w', `${width}px`);
  };
  update();
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(update);
  observer.observe(corner);
  return () => observer.disconnect();
}
