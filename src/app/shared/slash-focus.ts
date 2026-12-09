import { DestroyRef, inject } from '@angular/core';

/**
 * Pressing "/" focuses the page's search box, as on most web apps -- unless
 * the person is already typing in a field. Call from an injection context.
 */
export function focusSearchOnSlash(target: () => HTMLInputElement | undefined): void {
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))) return;
    const input = target();
    if (!input) return;
    event.preventDefault();
    input.focus();
    input.select();
  };
  document.addEventListener('keydown', onKey);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('keydown', onKey));
}
