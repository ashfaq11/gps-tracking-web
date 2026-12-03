import { Component, computed, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { createPoller } from '../../core/polling';
import { Announcement } from '../../core/models';
import { TranslatePipe } from '../pipes/translate.pipe';

const STORAGE_KEY = 'announcements.dismissed';
/** How many are shown before "+N more". */
const SHOWN = 2;
const REFRESH_MS = 5 * 60_000;

function loadDismissed(): number[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number') : [];
  } catch {
    return [];
  }
}

function saveDismissed(ids: number[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(-200)));
  } catch {
    // Private window or blocked storage: it just comes back next time.
  }
}

/**
 * The notices an admin wrote (GET /announcements), as a slim banner pinned to
 * the top of the page: blue for info, amber for a warning, red for critical. Info and
 * warning can be dismissed (remembered on this device by id); a critical one
 * stays until it ends. Fetched when it appears (that is, on sign-in), every
 * five minutes and when the tab comes back into view; a failure is silent --
 * a notice is never worth an error.
 */
@Component({
  selector: 'app-announcement-banner',
  imports: [TranslatePipe],
  template: `
    @if (visible().length) {
      <div class="stack" role="region" [attr.aria-label]="'announce.region' | translate">
        @for (a of visible(); track a.id) {
          <div class="item" [class]="a.level" [attr.role]="a.level === 'critical' ? 'alert' : 'status'">
            <div class="text">
              <strong>{{ a.title }}</strong>
              @if (a.body) {
                <span>{{ a.body }}</span>
              }
            </div>
            @if (a.level !== 'critical') {
              <button
                type="button"
                class="ghost x"
                [attr.aria-label]="'announce.dismiss' | translate"
                (click)="dismiss(a.id)"
              >
                &times;
              </button>
            }
          </div>
        }
        @if (hidden() > 0) {
          <button type="button" class="more" (click)="expanded.set(true)">
            {{ 'announce.more' | translate: { count: hidden() } }}
          </button>
        }
      </div>
    }
  `,
  styles: `
    /* Pinned to the top of the screen so it stays in view while the page
       scrolls, above maps and cards. */
    :host { display: block; position: sticky; top: 0; z-index: 1300; }
    @media (max-width: 860px) { :host { top: calc(var(--header-h) + env(safe-area-inset-top, 0px)); } }
    /* Desktop keeps the theme and language pill fixed at the top right; it sat
       over this banner's close button, so the banner stops short of it. */
    @media (min-width: 861px) { :host { padding-right: 96px; } }
    .stack { display: grid; gap: 6px; margin: 8px 20px 0; max-width: 1460px; }
    .item { box-shadow: var(--shadow); }
    @media (min-width: 1540px) { .stack { margin-inline: auto; } }
    .item { display: flex; align-items: flex-start; gap: 8px; padding: 8px 12px; border-radius: var(--radius-sm);
      border: 1px solid; font-size: 0.875rem; }
    .text { flex: 1; display: grid; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
    .info { background: #dbeafe; border-color: #93c5fd; color: #1e3a8a; }
    .warning { background: #fef3c7; border-color: #fcd34d; color: #78350f; }
    .critical { background: #fee2e2; border-color: #fca5a5; color: #7f1d1d; }
    :host-context(:root[data-theme='dark']) .info { background: #1e3a5f; border-color: #2563eb; color: #dbeafe; }
    :host-context(:root[data-theme='dark']) .warning { background: #4a3a10; border-color: #b45309; color: #fef3c7; }
    :host-context(:root[data-theme='dark']) .critical { background: #4c1d1d; border-color: #b91c1c; color: #fee2e2; }
    @media (prefers-color-scheme: dark) {
      :host-context(:root:not([data-theme='light'])) .info { background: #1e3a5f; border-color: #2563eb; color: #dbeafe; }
      :host-context(:root:not([data-theme='light'])) .warning { background: #4a3a10; border-color: #b45309; color: #fef3c7; }
      :host-context(:root:not([data-theme='light'])) .critical { background: #4c1d1d; border-color: #b91c1c; color: #fee2e2; }
    }
    .x { border: 0; background: transparent; color: inherit; font-size: 1.25rem; line-height: 1; min-width: 32px; min-height: 32px;
      margin: -6px -6px -6px 0; border-radius: 999px; cursor: pointer; }
    .x:hover { background: rgba(127, 127, 127, 0.18); }
    .more { justify-self: start; border: 0; background: transparent; color: var(--accent); cursor: pointer; padding: 2px 4px; }
  `,
})
export class AnnouncementBanner {
  private readonly api = inject(ApiService);

  private readonly live = signal<Announcement[]>([]);
  private readonly dismissed = signal<number[]>(loadDismissed());
  protected readonly expanded = signal(false);

  /** Live, minus what this person dismissed (a critical one cannot be). */
  private readonly open = computed(() =>
    this.live().filter((a) => a.level === 'critical' || !this.dismissed().includes(a.id)),
  );
  protected readonly visible = computed(() =>
    this.expanded() ? this.open() : this.open().slice(0, SHOWN),
  );
  protected readonly hidden = computed(() => (this.expanded() ? 0 : Math.max(0, this.open().length - SHOWN)));

  // Looks on appearing, every REFRESH_MS, and when the tab is shown again.
  private readonly poller = createPoller(() => this.load(), signal(REFRESH_MS));

  constructor() {
    this.load();
  }

  protected dismiss(id: number): void {
    this.dismissed.update((ids) => [...ids, id]);
    saveDismissed(this.dismissed());
  }

  private load(): void {
    this.api.announcements().subscribe({
      next: (rows) => this.live.set(rows),
      error: () => undefined,
    });
  }
}
