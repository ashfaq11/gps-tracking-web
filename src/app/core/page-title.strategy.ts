import { Injectable, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';

/**
 * The route's own title, held as a signal so the app can put the unread
 * alert count in front of it ("(3) Live map - GPS Tracking"): someone with
 * the dashboard in a background tab sees new alerts without switching to it.
 *
 * Kept free of other services on purpose -- the router builds this early,
 * and AlertCenter (via AuthService) would loop back to the router.
 */
@Injectable({ providedIn: 'root' })
export class PageTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly baseTitle = signal(this.title.getTitle());

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const built = this.buildTitle(snapshot);
    if (built !== undefined) this.baseTitle.set(built);
    this.title.setTitle(withCount(this.baseTitle(), this.count));
  }

  private count = 0;

  /** Called by the app whenever the unread count changes. */
  setUnread(count: number): void {
    this.count = count;
    this.title.setTitle(withCount(this.baseTitle(), count));
  }
}

export function withCount(base: string, count: number): string {
  if (count <= 0) return base;
  return `(${count > 99 ? '99+' : count}) ${base}`;
}
